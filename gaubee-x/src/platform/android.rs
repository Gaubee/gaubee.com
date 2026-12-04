//! Android 公共 Downloads 发布（MediaStore，API 29+）。
//!
//! 下载仍先落到应用私有目录（随时可读进度、失败可重试），完成后再通过
//! JNI 把文件复制进 `MediaStore.Downloads`，让系统「文件」/「下载」应用能看到。
//! 这里不依赖 `nsh-platform-android`，只用 `jni` + `ndk-context`，避免和
//! NSH 平台 crate 的版本耦合；NSH 启动时已经把 JavaVM 与 application
//! Context 放进 `ndk-context`。

use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;

use jni::JNIEnv;
use jni::objects::{JObject, JValue};

use super::Result;
use crate::platform::Platform;

/// 分块复制的大小：64 KiB，和 `OutputStream.write(byte[])` 的常用块一致。
const BUFFER_SIZE: usize = 64 * 1024;

/// 隐藏诊断：写一个 1 KiB 的假 mp4 到应用私有目录，再走真实发布流程。
/// 结果只写 logcat（tag `gaubee-x`），不弹 UI、不影响登录。
pub fn run_selftest(platform: Arc<dyn Platform>) {
    let file_name = "gaubee-x-selftest.mp4";
    let path = platform.download_dir().join(file_name);
    if let Some(parent) = path.parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            log_i(&format!("SELFTEST_FAIL prepare dir: {error}"));
            return;
        }
    }
    if let Err(error) = std::fs::write(&path, vec![0u8; 1024]) {
        log_i(&format!("SELFTEST_FAIL write staging: {error}"));
        return;
    }
    match platform.publish_download(&path, file_name) {
        Ok(display) => log_i(&format!("SELFTEST_OK display={display}")),
        Err(error) => log_i(&format!("SELFTEST_FAIL publish: {error}")),
    }
}

/// 写一行 Android logcat（tag `gaubee-x`）；诊断失败时静默，不影响主流程。
pub fn log_i(message: &str) {
    // SAFETY: 同 publish_download，ndk-context 由 NSH 进程级初始化。
    let context = ndk_context::android_context();
    let Ok(vm) = (unsafe { jni::JavaVM::from_raw(context.vm().cast()) }) else {
        return;
    };
    let Ok(mut env) = vm.attach_current_thread() else {
        return;
    };
    let result = (|| -> jni::errors::Result<()> {
        let tag = env.new_string("gaubee-x")?;
        let message = env.new_string(message)?;
        env.call_static_method(
            "android/util/Log",
            "i",
            "(Ljava/lang/String;Ljava/lang/String;)I",
            &[JValue::Object(&tag), JValue::Object(&message)],
        )?;
        Ok(())
    })();
    if result.is_err() && env.exception_check().unwrap_or(false) {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }
}

/// 把私有下载文件发布到公共 Downloads，成功返回用户可见的保存位置。
pub fn publish_download(path: &Path, file_name: &str) -> Result<String> {
    // SAFETY: NSH 在创建首个 NshView 时初始化 ndk-context，JavaVM 与
    // application Context 的全局引用都保持到进程结束。
    let context = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(context.vm().cast()) }
        .map_err(|error| format!("获取 Android JavaVM 失败：{error}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|error| format!("附加 Android JNI 线程失败：{error}"))?;
    // SAFETY: 同上，Context 是 NSH 持有的进程级全局引用。
    let application: JObject<'static> = unsafe { JObject::from_raw(context.context().cast()) };

    let result = publish_inner(&mut env, &application, path, file_name);
    // 任何 JNI 异常都不能留到下一次调用（同一个线程可能继续下载）。
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }
    result
}

fn publish_inner(
    env: &mut JNIEnv<'_>,
    application: &JObject<'_>,
    path: &Path,
    file_name: &str,
) -> Result<String> {
    let sdk = env
        .get_static_field("android/os/Build$VERSION", "SDK_INT", "I")
        .and_then(|value| value.i())
        .map_err(|error| format!("读取 Android SDK 版本失败：{error}"))?;
    if sdk < 29 {
        // Android 9 及以下写公共目录需要 WRITE_EXTERNAL_STORAGE 运行时权限，
        // 不值得为一个保存动作弹权限框；保持私有路径并明确告知用户。
        return Ok(super::android_private_display(path));
    }

    let resolver = env
        .call_method(
            application,
            "getContentResolver",
            "()Landroid/content/ContentResolver;",
            &[],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("获取 ContentResolver 失败：{error}"))?;
    if resolver.as_raw().is_null() {
        return Err("获取 ContentResolver 失败：返回空对象".into());
    }

    let volume = env
        .new_string("external")
        .map_err(|error| format!("创建 MediaStore 卷名失败：{error}"))?;
    let collection = env
        .call_static_method(
            "android/provider/MediaStore$Downloads",
            "getContentUri",
            "(Ljava/lang/String;)Landroid/net/Uri;",
            &[JValue::Object(&volume)],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("获取公共 Downloads URI 失败：{error}"))?;
    if collection.as_raw().is_null() {
        return Err("获取公共 Downloads URI 失败：返回空 URI".into());
    }

    let values = env
        .new_object("android/content/ContentValues", "()V", &[])
        .map_err(|error| format!("创建 ContentValues 失败：{error}"))?;
    put_string(env, &values, super::MEDIA_COLUMN_DISPLAY_NAME, file_name)?;
    put_string(
        env,
        &values,
        super::MEDIA_COLUMN_MIME_TYPE,
        super::download_mime_type(file_name),
    )?;
    put_string(
        env,
        &values,
        super::MEDIA_COLUMN_RELATIVE_PATH,
        super::ANDROID_DOWNLOAD_RELATIVE_PATH,
    )?;
    put_int(env, &values, super::MEDIA_COLUMN_IS_PENDING, 1)?;

    let uri = env
        .call_method(
            &resolver,
            "insert",
            "(Landroid/net/Uri;Landroid/content/ContentValues;)Landroid/net/Uri;",
            &[JValue::Object(&collection), JValue::Object(&values)],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("在公共 Downloads 中创建文件失败：{error}"))?;
    if uri.as_raw().is_null() {
        return Err("在公共 Downloads 中创建文件失败：MediaStore 返回空 URI".into());
    }

    let result = write_public_copy(env, &resolver, &uri, path, file_name);
    if result.is_err() {
        // 任一步失败都删掉刚插入的行，避免留下不可见的 pending 空文件。
        delete_row(env, &resolver, &uri);
    }
    result
}

/// 打开输出流、复制内容、清除 pending 标记；失败由调用方删除 MediaStore 行。
fn write_public_copy(
    env: &mut JNIEnv<'_>,
    resolver: &JObject<'_>,
    uri: &JObject<'_>,
    path: &Path,
    file_name: &str,
) -> Result<String> {
    let mode = env
        .new_string("w")
        .map_err(|error| format!("创建写入模式失败：{error}"))?;
    let stream = env
        .call_method(
            resolver,
            "openOutputStream",
            "(Landroid/net/Uri;Ljava/lang/String;)Ljava/io/OutputStream;",
            &[JValue::Object(uri), JValue::Object(&mode)],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("打开公共 Downloads 输出流失败：{error}"))?;
    if stream.as_raw().is_null() {
        return Err("打开公共 Downloads 输出流失败：返回空流".into());
    }

    let write_result = (|| -> Result<()> {
        copy_file(env, &stream, path)?;
        env.call_method(&stream, "flush", "()V", &[])
            .map_err(|error| format!("刷新公共 Downloads 文件失败：{error}"))?;
        env.call_method(&stream, "close", "()V", &[])
            .map_err(|error| format!("关闭公共 Downloads 文件失败：{error}"))?;

        let done = env
            .new_object("android/content/ContentValues", "()V", &[])
            .map_err(|error| format!("创建完成标记失败：{error}"))?;
        put_int(env, &done, super::MEDIA_COLUMN_IS_PENDING, 0)?;
        let null = JObject::null();
        let updated = env
            .call_method(
                resolver,
                "update",
                "(Landroid/net/Uri;Landroid/content/ContentValues;Ljava/lang/String;[Ljava/lang/String;)I",
                &[
                    JValue::Object(uri),
                    JValue::Object(&done),
                    JValue::Object(&null),
                    JValue::Object(&null),
                ],
            )
            .map_err(|error| format!("发布公共 Downloads 失败：{error}"))?
            .i()
            .unwrap_or(0);
        if updated == 0 {
            return Err("发布公共 Downloads 失败：未能清除 pending 标记".into());
        }
        Ok(())
    })();

    if let Err(error) = write_result {
        // 写失败时流可能还没关；先清掉 Java 异常再清理，避免清理调用被异常挡住。
        let _ = env.exception_clear();
        let _ = env.call_method(&stream, "close", "()V", &[]);
        let _ = env.exception_clear();
        return Err(error);
    }

    // 公共副本已经可见，私有 staging 文件可以删掉；清理失败不影响结果。
    let _ = std::fs::remove_file(path);
    Ok(super::android_public_display(file_name))
}

/// 64 KiB 一块地把私有文件写进 Java `OutputStream`。
fn copy_file(env: &mut JNIEnv<'_>, stream: &JObject<'_>, path: &Path) -> Result<()> {
    let mut file = File::open(path).map_err(|error| format!("读取私有下载文件失败：{error}"))?;
    let mut buffer = vec![0u8; BUFFER_SIZE];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("读取私有下载文件失败：{error}"))?;
        if read == 0 {
            return Ok(());
        }
        // 每块一个 local frame：长视频会产生上千个 byte[] local ref，
        // 不释放会撞到 JNI local reference 上限。
        let written = env.with_local_frame(4, |env| -> jni::errors::Result<()> {
            let bytes = env.byte_array_from_slice(&buffer[..read])?;
            env.call_method(stream, "write", "([B)V", &[JValue::Object(&bytes)])?;
            Ok(())
        });
        if let Err(error) = written {
            return Err(format!("写入公共 Downloads 失败：{error}"));
        }
    }
}

fn put_string(env: &mut JNIEnv<'_>, values: &JObject<'_>, key: &str, value: &str) -> Result<()> {
    let key = env
        .new_string(key)
        .map_err(|error| format!("创建 ContentValues 键失败：{error}"))?;
    let value = env
        .new_string(value)
        .map_err(|error| format!("创建 ContentValues 值失败：{error}"))?;
    env.call_method(
        values,
        "put",
        "(Ljava/lang/String;Ljava/lang/String;)V",
        &[JValue::Object(&key), JValue::Object(&value)],
    )
    .map_err(|error| format!("写入 ContentValues 失败：{error}"))?;
    Ok(())
}

fn put_int(env: &mut JNIEnv<'_>, values: &JObject<'_>, key: &str, value: i32) -> Result<()> {
    let key = env
        .new_string(key)
        .map_err(|error| format!("创建 ContentValues 键失败：{error}"))?;
    let value = env
        .call_static_method(
            "java/lang/Integer",
            "valueOf",
            "(I)Ljava/lang/Integer;",
            &[JValue::Int(value)],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("创建 ContentValues 整数失败：{error}"))?;
    env.call_method(
        values,
        "put",
        "(Ljava/lang/String;Ljava/lang/Integer;)V",
        &[JValue::Object(&key), JValue::Object(&value)],
    )
    .map_err(|error| format!("写入 ContentValues 失败：{error}"))?;
    Ok(())
}

fn delete_row(env: &mut JNIEnv<'_>, resolver: &JObject<'_>, uri: &JObject<'_>) {
    // 先清掉之前的 Java 异常，保证 delete 能真正执行。
    let _ = env.exception_clear();
    let null = JObject::null();
    let _ = env.call_method(
        resolver,
        "delete",
        "(Landroid/net/Uri;Ljava/lang/String;[Ljava/lang/String;)I",
        &[
            JValue::Object(uri),
            JValue::Object(&null),
            JValue::Object(&null),
        ],
    );
    let _ = env.exception_clear();
}
