import { HelpLabel } from "@/components/HelpLabel";
import { Button, Empty, Input, InputNumber, Radio, Select, Table, Typography } from "antd";
import type { ReactNode } from "react";
import type { Asset } from "@/type/v3";
import { HARDWARE_INVENTORY_OPTIONS, type HardwareInventoryKey, type HardwareInventoryRow, type HardwareQueryItem, type HardwareQueryState } from "./analysisTypes";
const { Text, Title } = Typography;

export interface HardwareQueryViewProps {
  assetsCount: number;
  query: HardwareQueryState;
  matchedItems: HardwareQueryItem[];
  departmentOptions: Array<{ label: string; value: string }>;
  graphicsOptions: Array<{ label: string; value: string }>;
  cpuOptions: Array<{ label: string; value: string }>;
  inventoryKey: HardwareInventoryKey | "devices" | "renewal";
  visibleRows: HardwareInventoryRow[];
  search: string;
  onSearchChange: (value: string) => void;
  onInventoryKeyChange: (value: HardwareInventoryKey | "devices" | "renewal") => void;
  loading: boolean;
  onQueryChange: (updater: (value: HardwareQueryState) => HardwareQueryState) => void;
  onReset: () => void;
  onOpenDrillDown: (title: string, assets: Asset[]) => void;
  onOpenAsset: (asset: Asset, candidates?: Asset[]) => void;
  assetLink: (asset: Asset, candidates?: Asset[]) => ReactNode;
  statusLabel: (value: string) => string;
  formatDate: (value?: string) => string;
}

export const HardwareQueryView = ({
  assetsCount,
  query,
  matchedItems,
  departmentOptions,
  graphicsOptions,
  cpuOptions,
  inventoryKey, visibleRows, search, onSearchChange, onInventoryKeyChange,
  loading,
  onQueryChange,
  onReset,
  onOpenDrillDown,
  onOpenAsset,
  assetLink,
  statusLabel,
  formatDate,
}: HardwareQueryViewProps) => {
  const devices = inventoryKey === "devices" || inventoryKey === "renewal";
  const matchedAssets = matchedItems.map((item) => item.asset);
  return (
    <div className="npcink-v3-analysis-grid">
      <section className="npcink-v3-analysis-panel is-wide">
        <div className="npcink-v3-analysis-panel-head">
          <div><Title level={4}><HelpLabel label={`筛选电脑（${matchedItems.length} / ${assetsCount}）`} description="不同字段之间为 AND；部门、状态、显卡和 CPU 的多个值在字段内部为 OR。" /></Title></div>
          <Button onClick={onReset}>重置条件</Button>
        </div>
        <div className="npcink-v3-hardware-query-controls">
          <div><Text type="secondary">部门</Text><Select mode="multiple" allowClear showSearch placeholder="选择部门" options={departmentOptions} value={query.departments} onChange={(departments) => onQueryChange((value) => ({ ...value, departments }))} filterOption={(input, option) => String(option?.label || "").toLowerCase().includes(input.toLowerCase())} /></div>
          <div><Text type="secondary">状态</Text><Select mode="multiple" allowClear placeholder="选择状态" options={[{ label: "在用", value: "active" }, { label: "闲置", value: "inactive" }, { label: "维护", value: "maintenance" }, { label: "报废", value: "retired" }]} value={query.statuses} onChange={(statuses) => onQueryChange((value) => ({ ...value, statuses }))} /></div>
          <div><Text type="secondary">使用人</Text><Select allowClear placeholder="全部使用人" options={[{ label: "已分配", value: "assigned" }, { label: "未分配", value: "unassigned" }]} value={query.ownerMode} onChange={(ownerMode) => onQueryChange((value) => ({ ...value, ownerMode }))} /></div>
          <div><div className="npcink-v3-query-label"><Text type="secondary"><HelpLabel label="显卡" description="系列包含会忽略 NVIDIA、GeForce 等常见厂商词；精确型号要求规范化后的完整型号一致。" /></Text></div><Select mode="tags" allowClear showSearch placeholder="例如：4060" options={graphicsOptions} value={query.graphicsTerms} onChange={(graphicsTerms) => onQueryChange((value) => ({ ...value, graphicsTerms }))} filterOption={(input, option) => String(option?.label || "").toLowerCase().includes(input.toLowerCase())} /><Radio.Group size="small" optionType="button" buttonStyle="solid" options={[{ label: "系列包含", value: "contains" }, { label: "精确型号", value: "exact" }]} value={query.graphicsMode} onChange={(event) => onQueryChange((value) => ({ ...value, graphicsMode: event.target.value }))} /></div>
          <div><div className="npcink-v3-query-label"><Text type="secondary"><HelpLabel label="CPU" description="可输入多个 CPU 系列或型号；多个值之间按 OR 匹配。" /></Text></div><Select mode="tags" allowClear showSearch placeholder="例如：i5-12400 或 Ryzen 7" options={cpuOptions} value={query.cpuTerms} onChange={(cpuTerms) => onQueryChange((value) => ({ ...value, cpuTerms }))} filterOption={(input, option) => String(option?.label || "").toLowerCase().includes(input.toLowerCase())} /><Radio.Group size="small" optionType="button" buttonStyle="solid" options={[{ label: "系列包含", value: "contains" }, { label: "精确型号", value: "exact" }]} value={query.cpuMode} onChange={(event) => onQueryChange((value) => ({ ...value, cpuMode: event.target.value }))} /></div>
          <div><Text type="secondary">使用人姓名</Text><Input allowClear placeholder="姓名包含关键词" value={query.ownerKeyword} onChange={(event) => onQueryChange((value) => ({ ...value, ownerKeyword: event.target.value }))} /></div>
          <div><Text type="secondary">最低内存</Text><InputNumber min={1} max={1024} placeholder="不限" addonAfter="GB" value={query.minMemoryGb} onChange={(value) => onQueryChange((queryValue) => ({ ...queryValue, minMemoryGb: value || undefined }))} /></div>
          <div><Text type="secondary">最低硬盘</Text><InputNumber min={1} max={16384} placeholder="不限" addonAfter="GB" value={query.minDiskGb} onChange={(value) => onQueryChange((queryValue) => ({ ...queryValue, minDiskGb: value || undefined }))} /></div>
        </div>
      </section>
      <section className="npcink-v3-analysis-panel is-wide">
        <div className="npcink-v3-analysis-panel-head">
          <Radio.Group className="npcink-v3-hardware-inventory-tabs" aria-label="结果分类" value={inventoryKey}
            onChange={(event) => onInventoryKeyChange(event.target.value)}>
            <Radio.Button value="devices">设备明细</Radio.Button>
            <Radio.Button value="renewal">更新候选</Radio.Button>
            {HARDWARE_INVENTORY_OPTIONS.map(({ key, label }) => <Radio.Button key={key} value={key}>{label}</Radio.Button>)}
          </Radio.Group>
          {!devices ? <Input allowClear className="npcink-v3-hardware-inventory-search"
            placeholder="搜索型号或容量" value={search} onChange={(event) => onSearchChange(event.target.value)} /> : null}
        </div>
        {inventoryKey === "renewal" ? <Text type="secondary">按当前筛选和设置阈值列出，仅供核对，不自动处置。</Text> : null}
        {devices ? (
          <Table<HardwareQueryItem>
            rowKey={(item) => item.asset.uuid}
            size="middle"
            loading={loading}
            dataSource={matchedItems}
            pagination={{ defaultPageSize: 10, responsive: true, showTotal: (total) => `共 ${total} 台` }}
            columns={[
              { title: "使用人", width: 120, render: (_value, item) => item.asset.ownerName || <Text type="secondary">未分配</Text> },
              { title: "部门", width: 120, render: (_value, item) => item.asset.department || "未填写" },
              { title: "资产", width: 110, render: (_value, item) => assetLink(item.asset, matchedAssets) },
              ...(inventoryKey === "renewal" ? [{ title: "候选依据", width: 220, render: (_: unknown, item: HardwareQueryItem) => item.candidate?.reasons.join("、") }] : []),
              { title: "显卡", dataIndex: "graphics", ellipsis: true },
              { title: "CPU", dataIndex: "cpu", ellipsis: true },
              { title: "配置", width: 150, render: (_value, item) => `${item.memoryGb > 0 ? `${Number(item.memoryGb.toFixed(1))} GB` : "-"} / ${item.diskGb > 0 ? `${Number(item.diskGb.toFixed(0))} GB` : "-"}` },
              { title: "状态", width: 90, render: (_value, item) => statusLabel(item.asset.status) },
              { title: "最后采集", width: 180, render: (_value, item) => formatDate(item.asset.latestObservation?.observedAt) },
              { title: "操作", width: 80, fixed: "right", render: (_value, item) => <Button type="link" className="npcink-v3-link" onClick={() => onOpenAsset(item.asset, matchedAssets)}>查看</Button> },
            ]}
            scroll={{ x: inventoryKey === "renewal" ? 1320 : 1040 }}
            locale={{ emptyText: <Empty description="没有符合全部条件的电脑" /> }}
          />
        ) : <>
          <Text type="secondary">显示 {visibleRows.length} 项，占比按筛选后的 {matchedItems.length} 台电脑计算。仅统计有型号或容量的记录。</Text>
          <Table<HardwareInventoryRow>
            rowKey="key"
            size="middle"
            loading={loading}
            dataSource={visibleRows}
            pagination={{ defaultPageSize: 20, responsive: true, showTotal: (total) => `共 ${total} 项` }}
            columns={[
              { title: inventoryKey === "memory" ? "整机容量" : "型号", dataIndex: "label", render: (value, row) => <Button type="link" className="npcink-v3-link npcink-v3-inventory-model-link" onClick={() => onOpenDrillDown(`${value} 设备`, row.assets)}>{value}</Button> },
              { title: "补充信息", dataIndex: "detail", width: 220, render: (value) => value || <Text type="secondary">-</Text> },
              ...(inventoryKey === "disk" ? [{ title: "硬盘数", dataIndex: "componentCount", width: 100, sorter: (a: HardwareInventoryRow, b: HardwareInventoryRow) => a.componentCount - b.componentCount }] : []),
              { title: "设备数", dataIndex: "assetCount", width: 100, sorter: (a: HardwareInventoryRow, b: HardwareInventoryRow) => a.assetCount - b.assetCount },
              { title: "设备占比", dataIndex: "percent", width: 120, render: (value: number) => `${value.toFixed(1)}%`, sorter: (a: HardwareInventoryRow, b: HardwareInventoryRow) => a.percent - b.percent },
              { title: "操作", width: 100, render: (_value: unknown, row: HardwareInventoryRow) => <Button type="link" className="npcink-v3-link" onClick={() => onOpenDrillDown(`${row.label} 设备`, row.assets)}>查看设备</Button> },
            ]}
            scroll={{ x: 760 }}
            locale={{ emptyText: <Empty description={search ? "没有匹配的硬件型号" : "暂无可统计的硬件"} /> }}
          />
        </>}
      </section>
    </div>
  );
};
