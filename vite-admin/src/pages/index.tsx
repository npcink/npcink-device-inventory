import { Grid, Tabs } from "antd";
import { lazy, Suspense, useState } from "react";
import { WORKSPACE_TAB_STORAGE_KEY } from "@/pages/shared/options";
import { loadStoredTab, saveStoredTab } from "@/pages/shared/storage";

const AssetWorkspace = lazy(() => import("./assets/AssetWorkspace").then((module) => ({ default: module.AssetWorkspace })));
const ChangeWorkspace = lazy(() => import("./events/ChangeWorkspace").then((module) => ({ default: module.ChangeWorkspace })));
const SettingsWorkspace = lazy(() => import("./settings/SettingsWorkspace").then((module) => ({ default: module.SettingsWorkspace })));

export const WORKSPACE_TAB_KEYS = ["assets", "events", "settings"] as const;
type WorkspaceKey = (typeof WORKSPACE_TAB_KEYS)[number];

const workspaceKey = (value: string) => WORKSPACE_TAB_KEYS.find((tab) => tab === value) ?? "assets";

export const InventoryAdmin = () => {
  const [activeTab, setActiveTab] = useState<WorkspaceKey>(() =>
    loadStoredTab(WORKSPACE_TAB_STORAGE_KEY, WORKSPACE_TAB_KEYS, "assets")
  );
  const { md } = Grid.useBreakpoint();
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const headerActions = md && activeTab !== "events";
  const items = [
    { key: "assets", label: "资产台账", children: <AssetWorkspace actionHost={md && activeTab === "assets" ? actionHost : null} /> },
    { key: "events", label: "变更记录", children: <ChangeWorkspace /> },
    { key: "settings", label: "设置", children: <SettingsWorkspace actionHost={md && activeTab === "settings" ? actionHost : null} /> },
  ];
  const openWorkspaceTab = (tab: WorkspaceKey) => {
    setActiveTab(tab);
    saveStoredTab(WORKSPACE_TAB_STORAGE_KEY, tab);
  };
  return (
    <div className={activeTab === "settings" ? "npcink-v3-app is-settings-workspace" : "npcink-v3-app"}>
      <Suspense fallback={<div role="status">正在加载工作区…</div>}>
        <div className="npcink-v3-workspace-switcher">
          <select aria-label="切换工作区" value={activeTab} onChange={(event) => openWorkspaceTab(workspaceKey(event.target.value))}>
            {items.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <Tabs
          activeKey={activeTab}
          className="npcink-v3-workspace-tabs"
          tabBarExtraContent={headerActions ? <div ref={setActionHost} /> : undefined}
          tabBarGutter={18}
          onChange={(key) => openWorkspaceTab(workspaceKey(key))}
          items={items}
        />
      </Suspense>
    </div>
  );
};

export default InventoryAdmin;
