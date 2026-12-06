//! Android 公共 Downloads 发布（MediaStore，API 29+）。
//!
//! 下载仍先落到应用私有目录（随时可读进度、失败可重试），完成后再通过
//! JNI 把文件复制进 `MediaStore.Downloads`，让系统「文件」/「下载」应用能看到。
//! 这里不依赖 `nsh-platform-android`，只用 `jni` + `ndk-context`，避免和
//! NSH 平台 crate 的版本耦合；NSH 启动时已经把 JavaVM 与 application
//! Context 放进 `ndk-context`。
//!
//! 本地 nshpkg（`launch_package`）也在这里：用 `Intent` 打开宿主的
//! `MiniAppActivity`，包路径与天花板 JSON 作为 extra 传过去；验签、运行与
//! 能力收窄都在 Activity 里做（见 `crate::packages` 与 `nsh.json` 的
//! `android.application` 注入）。

use std::fs::File;
use std::io::Read;
use std::path::Path;

use jni::JNIEnv;
use jni::objects::{JObject, JValue};

use super::Result;

/// 分块复制的大小：64 KiB，和 `OutputStream.write(byte[])` 的常用块一致。
const BUFFER_SIZE: usize = 64 * 1024;

/// 宿主 `MiniAppActivity` 的完整类名（`android/res/AndroidManifest.xml` 注入）。
pub const MINI_APP_ACTIVITY: &str = "com.gaubee.x.gaubee.MiniAppActivity";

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

/// 准备 JNIEnv 与 application Context（下载/安装共用）。
fn with_app_context<T>(f: impl FnOnce(&mut JNIEnv<'_>, &JObject<'_>) -> Result<T>) -> Result<T> {
    let context = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(context.vm().cast()) }
        .map_err(|error| format!("获取 Android JavaVM 失败：{error}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|error| format!("附加 Android JNI 线程失败：{error}"))?;
    let application: JObject<'static> = unsafe { JObject::from_raw(context.context().cast()) };
    let result = f(&mut env, &application);
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }
    result
}

/// 系统是否允许本应用安装 APK（Android 8+ 的「安装未知应用」开关）。
pub fn can_install_apps() -> Result<bool> {
    with_app_context(|env, application| {
        let manager = env
            .call_method(
                application,
                "getPackageManager",
                "()Landroid/content/pm/PackageManager;",
                &[],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("获取 PackageManager 失败：{error}"))?;
        if manager.as_raw().is_null() {
            return Ok(false);
        }
        let allowed = env
            .call_method(&manager, "canRequestPackageInstalls", "()Z", &[])
            .and_then(|value| value.z())
            .map_err(|error| format!("检查安装未知应用权限失败：{error}"))?;
        Ok(allowed)
    })
}

/// 打开系统「安装未知应用」授权页。
pub fn open_install_settings() -> Result<()> {
    with_app_context(|env, application| {
        let package = env
            .call_method(application, "getPackageName", "()Ljava/lang/String;", &[])
            .and_then(|value| value.l())
            .map_err(|error| format!("读取包名失败：{error}"))?;
        let prefix = env
            .new_string("package")
            .map_err(|error| format!("创建 package 前缀失败：{error}"))?;
        // 用 Uri.fromParts("package", pkg, null) 构造 package: URI 更稳。
        let null = JObject::null();
        let uri = env
            .call_static_method(
                "android/net/Uri",
                "fromParts",
                "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Landroid/net/Uri;",
                &[
                    JValue::Object(&prefix),
                    JValue::Object(&package),
                    JValue::Object(&null),
                ],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("创建设置 URI 失败：{error}"))?;
        let action = env
            .new_string("android.settings.MANAGE_UNKNOWN_APP_SOURCES")
            .map_err(|error| format!("创建设置 Action 失败：{error}"))?;
        let intent = env
            .new_object(
                "android/content/Intent",
                "(Ljava/lang/String;Landroid/net/Uri;)V",
                &[JValue::Object(&action), JValue::Object(&uri)],
            )
            .map_err(|error| format!("创建设置 Intent 失败：{error}"))?;
        env.call_method(
            &intent,
            "addFlags",
            "(I)Landroid/content/Intent;",
            &[JValue::Int(0x1000_0000)],
        )
        .map_err(|error| format!("设置设置页 Flag 失败：{error}"))?;
        env.call_method(
            application,
            "startActivity",
            "(Landroid/content/Intent;)V",
            &[JValue::Object(&intent)],
        )
        .map_err(|error| format!("打开安装未知应用设置失败：{error}"))?;
        Ok(())
    })
}

/// 用系统安装器打开已下载的 APK：FilesProvider 的 content:// URI + ACTION_VIEW。
pub fn install_apk(path: &Path) -> Result<()> {
    with_app_context(|env, application| {
        let path_string = env
            .new_string(path.display().to_string())
            .map_err(|error| format!("创建 APK 路径失败：{error}"))?;
        let file = env
            .new_object(
                "java/io/File",
                "(Ljava/lang/String;)V",
                &[JValue::Object(&path_string)],
            )
            .map_err(|error| format!("创建 APK File 失败：{error}"))?;
        // native 线程的 FindClass 只查 boot classpath，找不到 APK 里的应用类；
        // 先拿 Application.getClassLoader() 再 loadClass，反射调用
        // FilesProvider.uriFor(context, file) 拿到安装器可读的 content:// URI。
        let loader = env
            .call_method(
                application,
                "getClassLoader",
                "()Ljava/lang/ClassLoader;",
                &[],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("获取应用 ClassLoader 失败：{error}"))?;
        let class_name = env
            .new_string("com.longbridge.nsh.FilesProvider")
            .map_err(|error| format!("创建 FilesProvider 类名失败：{error}"))?;
        let provider_class = env
            .call_method(
                &loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&class_name)],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("加载 FilesProvider 类失败：{error}"))?;
        let context_class = env
            .find_class("android/content/Context")
            .map_err(|error| format!("加载 Context 类失败：{error}"))?;
        let file_class = env
            .find_class("java/io/File")
            .map_err(|error| format!("加载 File 类失败：{error}"))?;
        let parameter_types = env
            .new_object_array(2, "java/lang/Class", JObject::null())
            .map_err(|error| format!("创建方法参数类型数组失败：{error}"))?;
        env.set_object_array_element(&parameter_types, 0, &context_class)
            .and_then(|_| env.set_object_array_element(&parameter_types, 1, &file_class))
            .map_err(|error| format!("填充方法参数类型失败：{error}"))?;
        let method_name = env
            .new_string("uriFor")
            .map_err(|error| format!("创建 uriFor 方法名失败：{error}"))?;
        let method = env
            .call_method(
                &provider_class,
                "getMethod",
                "(Ljava/lang/String;[Ljava/lang/Class;)Ljava/lang/reflect/Method;",
                &[
                    JValue::Object(&method_name),
                    JValue::Object(&parameter_types),
                ],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("查找 uriFor 方法失败：{error}"))?;
        let arguments = env
            .new_object_array(2, "java/lang/Object", JObject::null())
            .map_err(|error| format!("创建 uriFor 参数数组失败：{error}"))?;
        env.set_object_array_element(&arguments, 0, application)
            .and_then(|_| env.set_object_array_element(&arguments, 1, &file))
            .map_err(|error| format!("填充 uriFor 参数失败：{error}"))?;
        let null = JObject::null();
        let uri = env
            .call_method(
                &method,
                "invoke",
                "(Ljava/lang/Object;[Ljava/lang/Object;)Ljava/lang/Object;",
                &[JValue::Object(&null), JValue::Object(&arguments)],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("调用 FilesProvider.uriFor 失败：{error}"))?;
        if uri.as_raw().is_null() {
            return Err("APK 不在应用私有目录，系统安装器无法读取".into());
        }
        let action = env
            .new_string("android.intent.action.VIEW")
            .map_err(|error| format!("创建安装 Action 失败：{error}"))?;
        let intent = env
            .new_object(
                "android/content/Intent",
                "(Ljava/lang/String;)V",
                &[JValue::Object(&action)],
            )
            .map_err(|error| format!("创建安装 Intent 失败：{error}"))?;
        let mime = env
            .new_string("application/vnd.android.package-archive")
            .map_err(|error| format!("创建 APK MIME 失败：{error}"))?;
        env.call_method(
            &intent,
            "setDataAndType",
            "(Landroid/net/Uri;Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::Object(&uri), JValue::Object(&mime)],
        )
        .map_err(|error| format!("设置安装 Intent 数据失败：{error}"))?;
        // FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK
        env.call_method(
            &intent,
            "addFlags",
            "(I)Landroid/content/Intent;",
            &[JValue::Int(0x1000_0001)],
        )
        .map_err(|error| format!("设置安装 Intent Flag 失败：{error}"))?;
        env.call_method(
            application,
            "startActivity",
            "(Landroid/content/Intent;)V",
            &[JValue::Object(&intent)],
        )
        .map_err(|error| format!("打开系统安装器失败：{error}"))?;
        Ok(())
    })
}

/// 应用私有 `files/` 目录：FilesProvider 只服务 files/cache 等根目录，
/// 安装包必须落在这里，系统安装器才拿得到 `content://` URI。
pub fn files_dir() -> Result<std::path::PathBuf> {
    with_app_context(|env, application| {
        let dir = env
            .call_method(application, "getFilesDir", "()Ljava/io/File;", &[])
            .and_then(|value| value.l())
            .map_err(|error| format!("获取应用 files 目录失败：{error}"))?;
        let path = env
            .call_method(&dir, "getAbsolutePath", "()Ljava/lang/String;", &[])
            .and_then(|value| value.l())
            .map_err(|error| format!("读取应用 files 路径失败：{error}"))?;
        let path: String = env
            .get_string(&jni::objects::JString::from(path))
            .map_err(|error| format!("读取应用 files 路径失败：{error}"))?
            .into();
        Ok(std::path::PathBuf::from(path))
    })
}

/// 本地包的落盘目录：应用私有 `files/packages/`。
///
/// Android 没有桌面那种 `~/.gaubee-x/packages` 语义；与 `auth.json`、更新包
/// 一样放在应用私有 `files/`，由宿主的安装流程（或 `adb push`）落进来。
pub fn packages_dir() -> Result<std::path::PathBuf> {
    Ok(files_dir()?.join("packages"))
}

/// 打开宿主的 `MiniAppActivity`，把包路径、能力天花板与 root 公钥作为
/// extra 传过去。
///
/// 用显式 `ComponentName`（而不是隐式 action），包名取 `application`
/// 自身的包名，因此宿主被改包名（`nsh package --id`）后仍能解析到自己。
/// 验签在设置页点击时已经做过一次（`crate::packages::launch`），真正运行
/// 前 Activity 里还会用 NSH 运行时自己的 `NshTrust.openPackage` 再验一次，
/// 并保留 rollback / revocation 语义。
#[allow(clippy::too_many_arguments)]
pub fn launch_package(
    path: &Path,
    name: &str,
    id: &str,
    version: &str,
    build: u64,
    root_public_key: &str,
    ceiling_json: &str,
) -> Result<()> {
    with_app_context(|env, application| {
        let package_name = env
            .call_method(application, "getPackageName", "()Ljava/lang/String;", &[])
            .and_then(|value| value.l())
            .map_err(|error| format!("读取包名失败：{error}"))?;
        let class_name = env
            .new_string(MINI_APP_ACTIVITY)
            .map_err(|error| format!("创建 MiniAppActivity 类名失败：{error}"))?;
        let component = env
            .new_object(
                "android/content/ComponentName",
                "(Ljava/lang/String;Ljava/lang/String;)V",
                &[JValue::Object(&package_name), JValue::Object(&class_name)],
            )
            .map_err(|error| format!("创建组件名失败：{error}"))?;
        let intent = env
            .new_object("android/content/Intent", "()V", &[])
            .map_err(|error| format!("创建 Intent 失败：{error}"))?;
        env.call_method(
            &intent,
            "setComponent",
            "(Landroid/content/ComponentName;)Landroid/content/Intent;",
            &[JValue::Object(&component)],
        )
        .map_err(|error| format!("设置 Intent 组件失败：{error}"))?;
        let put =
            |env: &mut JNIEnv<'_>, intent: &JObject<'_>, key: &str, value: &str| -> Result<()> {
                let key_text = env
                    .new_string(key)
                    .map_err(|error| format!("创建 {key} 键失败：{error}"))?;
                let value_text = env
                    .new_string(value)
                    .map_err(|error| format!("创建 {key} 值失败：{error}"))?;
                env.call_method(
                    intent,
                    "putExtra",
                    "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
                    &[JValue::Object(&key_text), JValue::Object(&value_text)],
                )
                .map_err(|error| format!("写入 {key} extra 失败：{error}"))?;
                Ok(())
            };
        let path_text = path.display().to_string();
        put(env, &intent, "com.gaubee.x.gaubee.PACKAGE", &path_text)?;
        put(env, &intent, "com.gaubee.x.gaubee.CEILING", ceiling_json)?;
        put(env, &intent, "com.gaubee.x.gaubee.ROOT", root_public_key)?;
        let title = format!("{name} · {id} v{version} (build {build})");
        put(env, &intent, "com.gaubee.x.gaubee.TITLE", &title)?;
        // FLAG_ACTIVITY_NEW_TASK：从非 Activity 上下文启动；宿主自己的
        // Activity 栈里已有页面时仍会在自己的任务里叠加。
        env.call_method(
            &intent,
            "addFlags",
            "(I)Landroid/content/Intent;",
            &[JValue::Int(0x1000_0000)],
        )
        .map_err(|error| format!("设置 Intent Flag 失败：{error}"))?;
        env.call_method(
            application,
            "startActivity",
            "(Landroid/content/Intent;)V",
            &[JValue::Object(&intent)],
        )
        .map_err(|error| format!("打开本地包页面失败：{error}"))?;
        Ok(())
    })
}

/// 系统当前是否深色模式：读 `Configuration.uiMode` 的 night 位。
pub fn system_dark_theme() -> Result<bool> {
    with_app_context(|env, application| {
        let resources = env
            .call_method(
                application,
                "getResources",
                "()Landroid/content/res/Resources;",
                &[],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("获取 Resources 失败：{error}"))?;
        let config = env
            .call_method(
                &resources,
                "getConfiguration",
                "()Landroid/content/res/Configuration;",
                &[],
            )
            .and_then(|value| value.l())
            .map_err(|error| format!("获取 Configuration 失败：{error}"))?;
        let ui_mode = env
            .get_field(&config, "uiMode", "I")
            .and_then(|value| value.i())
            .map_err(|error| format!("读取 uiMode 失败：{error}"))?;
        // Configuration.UI_MODE_NIGHT_MASK = 0x30,
        // UI_MODE_NIGHT_YES = 0x20。
        Ok(ui_mode & 0x30 == 0x20)
    })
}

/// 状态栏 + 导航栏前景色跟随主题：light theme 用深色图标，dark theme 用亮色图标。
///
/// NSH 的 `SystemUi.statusBar` 只设置状态栏；导航栏要自己拿当前 Activity 的
/// `WindowInsetsController`。该调用必须在 UI 线程，因此经
/// `run_on_main_thread` 调度；JNI 在闭包里自行 attach。
pub fn set_system_bar_theme(dark_theme: bool) -> Result<()> {
    let light_appearance = !dark_theme;
    let task = nsh_core::element::run_on_main_thread(move || {
        let result = (|| -> Result<()> {
            let context = ndk_context::android_context();
            let vm = unsafe { jni::JavaVM::from_raw(context.vm().cast()) }
                .map_err(|error| format!("获取 Android JavaVM 失败：{error}"))?;
            let mut env = vm
                .attach_current_thread()
                .map_err(|error| format!("附加 Android JNI 线程失败：{error}"))?;
            let Some(activity) = nsh::presenting_activity(&mut env)
                .map_err(|error| format!("获取当前 Activity 失败：{error}"))?
            else {
                return Err("当前没有可用的 Activity".into());
            };
            let sdk = env
                .get_static_field("android/os/Build$VERSION", "SDK_INT", "I")
                .and_then(|value| value.i())
                .unwrap_or(0);
            let window = env
                .call_method(
                    activity.as_obj(),
                    "getWindow",
                    "()Landroid/view/Window;",
                    &[],
                )
                .and_then(|value| value.l())
                .map_err(|error| format!("获取 Window 失败：{error}"))?;
            if sdk >= 30 {
                let controller = env
                    .call_method(
                        &window,
                        "getInsetsController",
                        "()Landroid/view/WindowInsetsController;",
                        &[],
                    )
                    .and_then(|value| value.l())
                    .map_err(|error| format!("获取 WindowInsetsController 失败：{error}"))?;
                if controller.as_raw().is_null() {
                    return Err("WindowInsetsController 为空".into());
                }
                // APPEARANCE_LIGHT_STATUS_BARS=8, APPEARANCE_LIGHT_NAVIGATION_BARS=16
                let mask = 8 | 16;
                env.call_method(
                    &controller,
                    "setSystemBarsAppearance",
                    "(II)V",
                    &[
                        JValue::Int(if light_appearance { mask } else { 0 }),
                        JValue::Int(mask),
                    ],
                )
                .map_err(|error| format!("设置系统栏外观失败：{error}"))?;
            } else {
                let decor = env
                    .call_method(&window, "getDecorView", "()Landroid/view/View;", &[])
                    .and_then(|value| value.l())
                    .map_err(|error| format!("获取 DecorView 失败：{error}"))?;
                let mut flags = env
                    .call_method(&decor, "getSystemUiVisibility", "()I", &[])
                    .and_then(|value| value.i())
                    .unwrap_or(0);
                // SYSTEM_UI_FLAG_LIGHT_STATUS_BAR (0x2000) / LIGHT_NAVIGATION_BAR (0x10)
                let light_flags = 0x2000 | 0x10;
                flags = if light_appearance {
                    flags | light_flags
                } else {
                    flags & !light_flags
                };
                env.call_method(
                    &decor,
                    "setSystemUiVisibility",
                    "(I)V",
                    &[JValue::Int(flags)],
                )
                .map_err(|error| format!("设置系统栏外观失败：{error}"))?;
            }
            Ok(())
        })();
        if let Err(error) = result {
            eprintln!("设置系统栏主题失败：{error}");
        }
    });
    drop(task);
    Ok(())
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
