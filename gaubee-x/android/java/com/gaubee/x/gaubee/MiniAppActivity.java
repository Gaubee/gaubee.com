// 宿主的内置小程序页面：在应用内独立 Activity 里运行一个已验签的本地 nshpkg。
//
// NSH 的 `NshView.runPackage` 负责把包跑起来（`NshTrust.openPackage` 验签、
// 解包都在 NSH 运行时里）。这一层只做宿主必须做的事：
//   1. root 公钥与能力天花板是**编译期常量**，不从 Intent 读——`exported=false`
//      只挡外部应用，不挡同进程/同包的代码，常量比 Intent 更难被绕过；
//   2. 在 `runPackage` 之前设置**最小能力天花板**（除 network 外全部关闭，
//      network 的 hosts/http/sockets 也为空）；收窄失败就拒绝运行，绝不回落到
//      「全开」；
//   3. 管生命周期：返回键交给 app，离开时 `destroy()` 回收引擎与线程。
// 顺序按 NSH 自己的 `DevActivity`：先 `setContentView` 再 `runPackage`；包句柄
// 在失败路径（`abort`）里 `close()`，成功交给 `runPackage` 后不再持有。
//
// 没有调用 NSH 的 `useStandaloneLimits`/`ownSystemBars`：它们是包内可见
// （`com.longbridge.nsh`），宿主类无法调用；因此这里按「嵌入宿主」的默认限额
// 运行（更保守），系统栏由本 Activity 管理。
//
// `openPackage` 在 UI 线程同步执行（与 `DevActivity` 相同）；试点包只有几 KB，
// 验签与解包在毫秒级。若将来要跑带大资源的包，再按 `NshTrust` 文档改成后台
// 线程验签、回主线程 `runPackage`。
package com.gaubee.x.gaubee;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import com.longbridge.nsh.NshPackage;
import com.longbridge.nsh.NshTrust;
import com.longbridge.nsh.NshView;

import java.io.File;
import java.io.IOException;

public final class MiniAppActivity extends Activity {
    /** 包路径（宿主的 Rust 侧写入），也是 Intent 唯一携带的包信息。 */
    public static final String EXTRA_PACKAGE = "com.gaubee.x.gaubee.PACKAGE";

    /**
     * 内置 root 公钥（base64，与 `assets/nshpkg/root.pub` 相同）。
     * 单测 `android_activity_constants_match_host` 保证两处一致。
     */
    public static final String ROOT_PUBLIC_KEY = "gzwnvdlKkq4SAdJ0wWM/s8YA0+MaM1MPosN5t0a0MmU=";

    /**
     * 能力天花板：除 network（同样为空）外全部关闭。
     * `nsh.json` 的 `capabilities` 语法；NSH 的 `Native.setGranted` 用
     * `parse_capabilities` 读它，单测 `ceiling_grants_nothing` 逐项断言。
     */
    public static final String CEILING_JSON = "{\"network\":{\"hosts\":[],\"http\":[],\"sockets\":[]}}";

    private NshView view;
    private NshTrust trust;

    public MiniAppActivity() {}

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        edgeToEdge();
        // 常见 configChanges（方向、尺寸、密度、字体、locale、深浅色等）已在
        // manifest 声明，旋转/换色不会重建；万一被系统重建，就整页重启包。
        // NSH 的 `enterActivity`/`leaveActivity` 是包内可见
        // （`com.longbridge.nsh`），宿主类无法调用，因此不把 `NshView` 搬到新
        // Activity（那会拿到已 destroy 的 view）。
        String path = getIntent().getStringExtra(EXTRA_PACKAGE);
        if (path == null) {
            finishWith("缺少打开本地包所需的参数");
            return;
        }
        File requested;
        try {
            requested = new File(path).getCanonicalFile();
        } catch (IOException e) {
            finishWith("无法读取包路径：" + e.getMessage());
            return;
        }
        // 只接受应用私有包目录里的文件；其它路径（包括同进程代码构造的
        // Intent）一律拒绝。
        File packagesDir;
        try {
            packagesDir = new File(getFilesDir(), "packages").getCanonicalFile();
        } catch (IOException e) {
            finishWith("无法读取包目录：" + e.getMessage());
            return;
        }
        if (!requested.toPath().startsWith(packagesDir.toPath())) {
            finishWith("包不在应用私有包目录，已拒绝运行");
            return;
        }

        NshView created = new NshView(new android.content.MutableContextWrapper(this));
        created.setErrorListener(message -> {
            // 包自身的错误照常记录；页面保留，用户返回即可。
            android.util.Log.e("gaubee-x", "miniapp: " + message);
        });
        setContentView(created);
        NshTrust opened = null;
        NshPackage pkg = null;
        try {
            if (!created.setGrantedCapabilities(CEILING_JSON)) {
                throw new IllegalArgumentException("能力天花板无效，已拒绝运行该包");
            }
            // 信任状态放在 files/ 下：已接受的最高 build 跨重启保留（防降级）。
            opened = new NshTrust(new File(getFilesDir(), "mini-app-trust"));
            if (!opened.addRoot(ROOT_PUBLIC_KEY)) {
                throw new IllegalArgumentException("内置 root 公钥无效，已拒绝运行该包");
            }
            pkg = opened.openPackage(requested);
            setTitle(pkg.appName + " · " + pkg.appId + " v" + pkg.version + " (build " + pkg.build + ")");
            created.runPackage(pkg);
            pkg = null; // runPackage 取得句柄，不再 close。
            view = created;
            trust = opened;
        } catch (NshPackage.RefusedException e) {
            abort(created, opened, pkg, "包被拒绝：" + e.getMessage());
            return;
        } catch (RuntimeException e) {
            abort(created, opened, pkg, "无法运行该包：" + e.getMessage());
            return;
        }
    }

    /**
     * 失败路径：关闭未运行的包与 trust store、销毁 view，再给出原因并结束。
     * 三段回收各自 try/finally：前一段抛错（例如 view.destroy 失败）时，后面的
     * trust 仍会被关闭。
     */
    private void abort(NshView created, NshTrust opened, NshPackage pkg, String message) {
        try {
            if (pkg != null) pkg.close();
        } finally {
            try {
                if (opened != null) opened.close();
            } finally {
                try {
                    created.destroy();
                } finally {
                    finishWith(message);
                }
            }
        }
    }

    private void finishWith(String message) {
        android.util.Log.w("gaubee-x", message);
        android.widget.Toast.makeText(this, message, android.widget.Toast.LENGTH_LONG).show();
        finish();
    }

    /** 与 NSH 页面一致的 edge-to-edge：内容画到系统栏下，安全区由 app 自己避让。 */
    @SuppressWarnings("deprecation")
    private void edgeToEdge() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        getWindow().setStatusBarColor(0);
        getWindow().setNavigationBarColor(0);
    }

    /** Android 12 及以下：先问 app 要不要消费返回。 */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (view == null || !view.handleBack()) super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        // view.destroy 抛错也不能漏掉 trust.close（否则 trust store 的句柄
        // 泄漏到进程结束）。
        try {
            if (view != null) {
                view.destroy();
                view = null;
            }
        } finally {
            try {
                if (trust != null) {
                    trust.close();
                    trust = null;
                }
            } finally {
                super.onDestroy();
            }
        }
    }
}
