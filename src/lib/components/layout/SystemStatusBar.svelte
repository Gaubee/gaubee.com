<!--
	SystemStatusBar：macOS 风格系统顶部状态栏（桌面/移动统一，全宽最高优先级）。

	正交意图：
	1. 原始需求（2026-07-24）：顶部状态栏横跨全宽，高于左侧 Dock；左侧 GaubeeOS logo + 当前场景名。
	2. 三段布局：左 LOGO 系统菜单（苹果菜单）+ 当前场景名（桌面/应用名→应用菜单）/ 右 tray 快捷入口。
	3. appMenus 声明式扩展点消费：appMenuRegistry 按 placement 过滤渲染。

	取代 MobileHeader（移动端顶栏）+ 废除底部 StatusBar（功能上移顶部）。
-->
<script lang="ts">
  import { DESKTOP_PATH } from '$lib/nav/controller'
  import { navStore } from '$lib/nav/nav.svelte'
  import { navController } from '$lib/nav/nav-controller-instance'
  import { appManager } from '$lib/apps/AppManager.svelte'
  import { appLoadStore } from '$lib/apps/app-load.svelte'
  import { appMenuRegistry } from '$lib/apps/menu/registry'
  import { routeDomainRegistry } from '$lib/apps/route-domain'
  import type { AppMenuItem } from '$lib/apps/menu/types'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import { gaubeeos } from '$lib/os/services'
  import { ACCOUNT_UNAVAILABLE } from '$lib/apps/builtin/account/service'
  import MinusIcon from '@lucide/svelte/icons/minus'
  import XIcon from '@lucide/svelte/icons/x'
  // 用 favicon-32.png（用户提供的 logo 处理后的小尺寸版本），状态栏小尺寸清晰
  const logoUrl = '/favicon-32.png'

  const navState = $derived(navStore.current)
  const isLoading = $derived(appLoadStore.isLoading)
  const account = $derived(gaubeeos.getAppService('account'))
  const accountState = $derived(account?.state ?? ACCOUNT_UNAVAILABLE)

  // 当前激活应用（识别子场景）
  const activeAppRoute = $derived(
    routeDomainRegistry.entryRouteForPath(navState.mainLocation.pathname) ??
      routeDomainRegistry.entryRouteForPath(navState.bottomLocation.pathname),
  )
  const activeAppId = $derived(appManager.findIdByRoute(activeAppRoute ?? ''))
  const activeApp = $derived(activeAppRoute ? appManager.findByRoute(activeAppRoute) : undefined)
  // 2026-12-08 工具迁出：SPA 桌面改由 /app 承载（根路径 `/` 是阅读站头版）。
  const onDesktop = $derived(navState.mainLocation.pathname === DESKTOP_PATH)

  // 三类菜单（按 placement 过滤）
  const systemMenus = $derived(appMenuRegistry.forPlacement('system'))
  const appMenus = $derived(appMenuRegistry.forPlacement('app', activeAppId ?? undefined))
  const trayMenus = $derived(appMenuRegistry.forPlacement('tray'))
  const desktopMenus = $derived(appMenuRegistry.forPlacement('desktop'))

  // 执行菜单项动作
  function runItem(item: AppMenuItem) {
    if (item.disabled) return
    if (item.onClick) {
      item.onClick()
    } else if (item.link) {
      // 若 link 是某非隐藏 entry activity 的 route，用 openApp（加入任务栏 + 聚焦）；
      // 否则 navigateMain（深链接，如 /article/xxx 或 hiddenFromNav activity 的 route）。
      // hiddenFromNav activity（如 account/app-store）走 deep link 渲染，
      // 不应 openApp（会错误加入 mainTabs，但它可能没注册 tabView 导致空白）。
      if (appManager.isEntryRouteVisible(item.link)) {
        navController.openApp(item.link)
      } else {
        navController.navigateMain(item.link)
      }
    }
  }

  // 最小化 = 显示桌面（保留应用在任务栏）。
  // 2026-12-08：SPA 桌面改由 /app 承载；根路径 `/` 是阅读站头版，不是桌面。
  function minimize() {
    navController.navigateMain(DESKTOP_PATH)
  }
  // 退出当前应用（移出任务栏）
  function quitCurrentApp() {
    if (activeAppRoute) navController.quitApp(activeAppRoute)
  }
</script>

<header
  class="system-statusbar glass-surface sticky top-0 z-[var(--z-shell-base)] flex h-9 shrink-0 items-center gap-1 px-2 text-xs relative"
>
  <!-- 左：GaubeeOS LOGO 系统菜单（苹果菜单） -->
  {#if systemMenus.length > 0}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger class="flex items-center rounded-md px-1 py-0.5 transition-colors hover:bg-accent">
        <img src={logoUrl} alt="GaubeeOS" class="size-5 shrink-0 rounded-md" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        {#each systemMenus as menu, mi (menu.id)}
          {#if mi > 0}<DropdownMenu.Separator />{/if}
          {#if menu.items}
            {#each menu.items as item (item.id)}
              {#if item.separator}
                <DropdownMenu.Separator />
              {:else}
                <DropdownMenu.Item
                  onclick={() => runItem(item)}
                  disabled={item.disabled}
                >
                  {#if item.icon}
                    {@const Icon = item.icon}
                    <Icon class="size-4" />
                  {/if}
                  <span>{item.title}</span>
                </DropdownMenu.Item>
              {/if}
            {/each}
          {/if}
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/if}

  <!-- 当前场景名（桌面态：纯文字；应用态：应用菜单 trigger） -->
  {#if activeApp && !onDesktop}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger class="flex max-w-[12rem] items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold transition-colors hover:bg-accent">
        <span class="truncate">{activeApp.name}</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        <!-- 应用自注册菜单项 -->
        {#each appMenus as menu, mi (menu.id)}
          {#if mi > 0}<DropdownMenu.Separator />{/if}
          {#if menu.items}
            {#each menu.items as item (item.id)}
              {#if item.separator}
                <DropdownMenu.Separator />
              {:else}
                <DropdownMenu.Item
                  onclick={() => runItem(item)}
                  disabled={item.disabled}
                >
                  {#if item.icon}
                    {@const Icon = item.icon}
                    <Icon class="size-4" />
                  {/if}
                  <span>{item.title}</span>
                </DropdownMenu.Item>
              {/if}
            {/each}
          {/if}
        {/each}
        {#if appMenus.length > 0}<DropdownMenu.Separator />{/if}
        <!-- 系统标准项：最小化 + 退出 -->
        <DropdownMenu.Item onclick={minimize}>
          <MinusIcon class="size-4" />
          <span>最小化</span>
        </DropdownMenu.Item>
        <DropdownMenu.Item onclick={quitCurrentApp}>
          <XIcon class="size-4" />
          <span>退出{activeApp.name}</span>
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {:else if desktopMenus.length > 0}
    <!-- 桌面态：桌面主菜单（"管理桌面"等） -->
    <DropdownMenu.Root>
      <DropdownMenu.Trigger class="flex items-center rounded-md px-1.5 py-0.5 font-semibold transition-colors hover:bg-accent">
        <span>桌面</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        {#each desktopMenus as menu, mi (menu.id)}
          {#if mi > 0}<DropdownMenu.Separator />{/if}
          {#if menu.items}
            {#each menu.items as item (item.id)}
              {#if item.separator}
                <DropdownMenu.Separator />
              {:else}
                <DropdownMenu.Item onclick={() => runItem(item)} disabled={item.disabled}>
                  {#if item.icon}
                    {@const Icon = item.icon}
                    <Icon class="size-4" />
                  {/if}
                  <span>{item.title}</span>
                </DropdownMenu.Item>
              {/if}
            {/each}
          {/if}
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {:else}
    <span class="px-1 font-semibold">桌面</span>
  {/if}

  <!-- 右：tray 快捷入口 -->
  <div class="ml-auto flex items-center gap-1">
    <!-- 登录态指示（已登录显头像） -->
    {#if accountState.loaded && accountState.authenticated && accountState.user}
      <img src={accountState.user.avatar_url} alt="" class="size-5 rounded-full" />
    {/if}

    <!-- tray 菜单（搜索/通知等右上角快捷入口） -->
    {#each trayMenus as menu (menu.id)}
      {@const Icon = menu.icon}
      {#if Icon}
        <button
          class="flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent"
          onclick={() => menu.onClick?.()}
          aria-label={menu.title}
          title={menu.title}
        >
          <Icon class="size-4" />
        </button>
      {/if}
    {/each}
  </div>

  <!-- 应用启动进度条（indeterminate，absolute 不占布局高度，贴在 header 底边） -->
  {#if isLoading}
    <div class="app-loading-bar" aria-hidden="true"></div>
  {/if}
</header>

<style>
  /* 应用启动进度条：indeterminate 滑动细线，贴在 header 底边（border-b 之上）。
   * absolute 定位脱离文档流，不影响 header 高度。颜色跟随 shadcn --primary 主题色。 */
  .app-loading-bar {
    position: absolute;
    bottom: -1px;
    left: 0;
    right: 0;
    height: 2px;
    background: linear-gradient(
      90deg,
      transparent 0%,
      var(--primary) 50%,
      transparent 100%
    );
    background-size: 200% 100%;
    animation: app-loading-slide 1.2s ease-in-out infinite;
    pointer-events: none;
    z-index: 1;
  }
  @keyframes app-loading-slide {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .app-loading-bar {
      animation: none;
      opacity: 0.6;
    }
  }
</style>
