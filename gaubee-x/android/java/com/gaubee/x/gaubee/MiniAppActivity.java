// 宿主的内置小程序页面：在应用内独立 Activity 里运行一个已验签的本地 nshpkg。
//
// NSH 的 `NshView.runPackage` 负责把包跑起来（`NshTrust.openPackage` 验签、
// 解包、rollback/revocation 语义都在 NSH 运行时里）。这一层只做宿主必须做的
// 三件事：
//   1. 建 trust store 并信任内置 root 公钥（与 `assets/nshpkg/root.pub` 相同，
//      由 Rust 侧 `crate::platform::android::launch_package` 以 extra 传入）；
//   2. 在 `runPackage` 之前设置**最小能力天花板**（extra 传入的 JSON）；
//      收窄失败就拒绝运行，绝不回落到「全开」；
//   3. 管生命周期：返回键交给 app，离开时 `destroy()` 回收引擎与线程。
//
// `openPackage` 在 UI 线程同步执行（与 NSH 自己的 `DevActivity` 相同）；试点包
// 只有几 KB，验签与解包在毫秒级。若将来要跑带大资源的包，再按 `NshTrust`
// 文档改成后台线程验签、回主线程 `runPackage`。
package com.gaubee.x.gaubee;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import com.longbridge.nsh.NshPackage;
import com.longbridge.nsh.NshTrust;
import com.longbridge.nsh.NshView;

import java.io.File;

public final class MiniAppActivity extends Activity {
    /** 包路径（宿主的 Rust 侧写入）。 */
    public static final String EXTRA_PACKAGE = "com.gaubee.x.gaubee.PACKAGE";
    /** 能力天花板 JSON；缺失或无效就不运行。 */
    public static final String EXTRA_CEILING = "com.gaubee.x.gaubee.CEILING";
    /** 内置 root 公钥（base64，逗号分隔可传多把）。 */
    public static final String EXTRA_ROOT = "com.gaubee.x.gaubee.ROOT";
    /** 已被宿主验签过的应用 id/名字/版本，仅用于标题。 */
    public static final String EXTRA_TITLE = "com.gaubee.x.gaubee.TITLE";

    private NshView view;
    private NshTrust trust;

    public MiniAppActivity() {}

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        edgeToEdge();
        // 常见 configChanges（方向、尺寸、密度、字体、locale 等）已在 manifest
        // 声明，旋转不会重建；万一被系统重建，就整页重启包。NSH 的
        // `enterActivity`/`leaveActivity` 是包内可见（`com.longbridge.nsh`），
        // 宿主类无法调用，因此不把 `NshView` 搬到新 Activity（那会拿到已
        // destroy 的 view）。
        String path = getIntent().getStringExtra(EXTRA_PACKAGE);
        String ceiling = getIntent().getStringExtra(EXTRA_CEILING);
        String root = getIntent().getStringExtra(EXTRA_ROOT);
        if (path == null || ceiling == null || root == null) {
            finishWith("缺少打开本地包所需的参数");
            return;
        }

        NshView created = new NshView(new android.content.MutableContextWrapper(this));
        created.setErrorListener(message -> {
            // 包自身的错误照常记录；页面保留，用户返回即可。
            android.util.Log.e("gaubee-x", "miniapp: " + message);
        });
        if (!created.setGrantedCapabilities(ceiling)) {
            created.destroy();
            finishWith("能力天花板无效，已拒绝运行该包");
            return;
        }
        NshTrust opened = null;
        try {
            // 信任状态放在 files/ 下：rollback 保护跨重启生效。
            opened = new NshTrust(new File(getFilesDir(), "mini-app-trust"));
            boolean trusted = false;
            for (String key : root.split("[,\\s]+")) {
                if (!key.trim().isEmpty()) trusted |= opened.addRoot(key.trim());
            }
            if (!trusted) {
                opened.close();
                created.destroy();
                finishWith("内置 root 公钥无效，已拒绝运行该包");
                return;
            }
            NshPackage pkg = opened.openPackage(new File(path));
            created.runPackage(pkg);
            view = created;
            trust = opened;
        } catch (NshPackage.RefusedException e) {
            if (opened != null) opened.close();
            created.destroy();
            finishWith("包被拒绝：" + e.getMessage());
            return;
        } catch (RuntimeException e) {
            if (opened != null) opened.close();
            created.destroy();
            finishWith("无法运行该包：" + e.getMessage());
            return;
        }
        setContentView(created);
        String title = getIntent().getStringExtra(EXTRA_TITLE);
        if (title != null && !title.isEmpty()) setTitle(title);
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
        if (view != null) {
            view.destroy();
            view = null;
        }
        if (trust != null) {
            trust.close();
            trust = null;
        }
        super.onDestroy();
    }
}
