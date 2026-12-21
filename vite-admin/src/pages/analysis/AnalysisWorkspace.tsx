import { HelpLabel } from "@/components/HelpLabel";
import { lazy } from "react";
import { DeferredPanel } from "@/components/DeferredPanel";
import {
  assetValueSummary,
  buildHardwareInventoryRows,
  buildHardwareQueryItems,
  filterHardwareQueryItems,
} from "@/components/analysis/analysisData";
import { AnalysisDistribution, analysisDistribution } from "@/components/analysis/AnalysisDistribution";
import {
  COLLECTION_BAND_META,
  HARDWARE_INVENTORY_OPTIONS,
  createEmptyHardwareQuery,
  type AnalysisViewKey,
  type AssetCompletenessRow,
  type HardwareInventoryKey,
  type HardwareQueryItem,
  type HardwareQueryState,
} from "@/components/analysis/analysisTypes";
import { ValueOverviewView } from "@/components/analysis/AssetPlanningViews";
import { CollectionHealthView } from "@/components/analysis/CollectionHealthView";
import { DataQualityView } from "@/components/analysis/DataQualityView";
import { ChangesExport } from "@/components/analysis/ChangesExport";
import { HardwareQueryView } from "@/components/analysis/HardwareQueryView";
import { getSettings } from "@/services/v3";
import type { Asset } from "@/type/v3";
import {
  assetHardwareContext,
  firstText,
  getRecord,
  collectionAgeBand,
  collectionAgeDays,
  detectHardwareIssues,
  issueGroup,
} from "@/utils/hardwareAudit";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Modal, Spin, Table, Typography } from "antd";
import { useMemo, useState } from "react";
import { AssetBatchLimitError, fetchAllAssets } from "@/pages/shared/assets";
import { normalizeDepartmentList } from "@/pages/shared/departments";
import { renewalForAsset, effectiveFinancialResidualValue } from "@/pages/shared/finance";
import { STATUS_OPTIONS } from "@/pages/shared/options";
import {
  assetTypeLabel,
  formatDate,
  formatDateInput,
  formatMoney,
  statusLabel,
} from "@/pages/shared/presentation";
import { csvCell, downloadCsvFile } from "@/pages/shared/tabular";

const { Text, Title } = Typography;

const DetailDrawer = lazy(() => import("@/pages/assets/DetailDrawer").then((module) => ({ default: module.DetailDrawer })));

export const AnalysisWorkspace = () => {
  const [analysisViewKey, setView] = useState<AnalysisViewKey>("summary");
  const [selectedGroup, setSelectedGroup] = useState<string>();
  const [selectedType, setSelectedType] = useState<string>();
  const [selectedMissingField, setSelectedMissingField] = useState<string>();
  const [hardwareInventoryKey, setHardwareInventoryKey] = useState<HardwareInventoryKey | "devices" | "renewal">("devices");
  const [hardwareInventorySearch, setHardwareInventorySearch] = useState("");
  const [hardwareQuery, setHardwareQuery] = useState<HardwareQueryState>(createEmptyHardwareQuery);
  const [drillDown, setDrillDown] = useState<{ title: string; assets: Asset[] } | null>(null);
  const [detailAsset, setDetailAsset] = useState<Asset | null>(null);
  const [detailAssets, setDetailAssets] = useState<Asset[]>([]);
  const needsHardware = analysisViewKey === "query" || analysisViewKey === "quality";
  const assetsQuery = useQuery(
    ["v3-analysis-assets", needsHardware ? "hardware" : "summary"],
    ({ signal }) => fetchAllAssets(
      { assetScope: needsHardware ? "computer" : "all", includeHardware: needsHardware },
      { signal, maxAssets: 2000 }
    ),
    { staleTime: 60_000, retry: (attempt, error) => !(error instanceof AssetBatchLimitError) && attempt < 2 }
  );
  const analysisNow = assetsQuery.dataUpdatedAt;
  const showRenewal = analysisViewKey === "query" && hardwareInventoryKey === "renewal";
  const needsSettings = analysisViewKey === "value" || showRenewal;
  const settingsQuery = useQuery(["v3-settings"], getSettings, { enabled: needsSettings || Boolean(detailAsset), staleTime: 60_000 });
  const missingProjection = assetsQuery.data?.some((asset) => asset.assetType === "computer" && (
    (analysisViewKey === "quality" && !Array.isArray(asset.missingFields)) ||
    (analysisViewKey === "query" && !Array.isArray(asset.inventoryHardware?.disks))
  ));
  const analysisContentReady = !missingProjection && assetsQuery.isSuccess && (!needsSettings || settingsQuery.isSuccess);
  const analysisLoading = assetsQuery.isFetching || (needsSettings && settingsQuery.isFetching);
  const canExportAnalysis = analysisContentReady && !analysisLoading;
  const allAssets = useMemo(
    () => (assetsQuery.data || []).filter((asset) => asset.status !== "deleted"),
    [assetsQuery.data]
  );
  const assets = useMemo(() => allAssets.filter((asset) => asset.assetType === "computer"), [allAssets]);
  const hardwareQueryItems = useMemo<HardwareQueryItem[]>(() => analysisViewKey === "query" && !missingProjection ? buildHardwareQueryItems(assets) : [], [analysisViewKey, assets, missingProjection]);
  const matchedHardwareQueryItems = useMemo(() => {
    const matches = filterHardwareQueryItems(hardwareQueryItems, hardwareQuery);
    if (!showRenewal) return matches;
    const settings = settingsQuery.data;
    if (!settings) return [];
    const now = new Date(analysisNow);
    return matches.map((item) => ({ ...item, candidate: renewalForAsset(item.asset, settings, now) }))
      .filter(({ candidate }) => candidate.reasons.length > 0)
      .sort((a, b) => b.candidate.reasons.length - a.candidate.reasons.length || a.asset.id - b.asset.id);
  }, [hardwareQueryItems, hardwareQuery, showRenewal, settingsQuery.data, analysisNow]);
  const hardwareDepartmentOptions = useMemo(() => analysisDistribution(assets.map((asset) => asset.department || "未填写")).map((row) => ({ label: `${row.label}（${row.value}）`, value: row.label })), [assets]);
  const hardwareGraphicsOptions = useMemo(() => analysisDistribution(hardwareQueryItems.map((item) => item.graphics).filter(Boolean)).map((row) => ({ label: `${row.label}（${row.value}）`, value: row.label })), [hardwareQueryItems]);
  const hardwareCpuOptions = useMemo(() => analysisDistribution(hardwareQueryItems.map((item) => item.cpu).filter(Boolean)).map((row) => ({ label: `${row.label}（${row.value}）`, value: row.label })), [hardwareQueryItems]);
  const visibleHardwareInventoryRows = useMemo(() => {
    if (hardwareInventoryKey === "devices" || hardwareInventoryKey === "renewal") return [];
    const keyword = hardwareInventorySearch.trim().toLowerCase();
    return buildHardwareInventoryRows(matchedHardwareQueryItems.map(({ asset }) => asset), hardwareInventoryKey)
      .filter((row) => `${row.label} ${row.detail}`.toLowerCase().includes(keyword));
  }, [matchedHardwareQueryItems, hardwareInventoryKey, hardwareInventorySearch]);
  const issues = useMemo(() => analysisViewKey === "quality" ? detectHardwareIssues(assets) : [], [assets, analysisViewKey]);
  const groupOptions = useMemo(
    () =>
      Array.from(new Set(issues.map((issue) => issueGroup(issue.type))))
        .sort((a, b) => a.localeCompare(b, "zh-CN"))
        .map((value) => ({ label: value, value })),
    [issues]
  );
  const typeOptions = useMemo(
    () =>
      Array.from(
        new Set(
          issues
            .filter((issue) => !selectedGroup || issueGroup(issue.type) === selectedGroup)
            .map((issue) => issue.type)
        )
      )
        .sort((a, b) => a.localeCompare(b, "zh-CN"))
        .map((value) => ({ label: value, value })),
    [issues, selectedGroup]
  );
  const visibleIssues = useMemo(
    () =>
      issues.filter(
        (issue) =>
          (!selectedGroup || issueGroup(issue.type) === selectedGroup) &&
          (!selectedType || issue.type === selectedType)
      ),
    [issues, selectedGroup, selectedType]
  );
  const connectedCount = assets.filter((asset) => Boolean(asset.latestObservation?.observedAt)).length;
  const duplicateRiskGroups = new Set(
    issues
      .filter((issue) => issueGroup(issue.type) === "重复风险")
      .map((issue) => issue.duplicateGroupKey)
      .filter(Boolean)
  ).size;
  const departmentRows = useMemo(() => analysisDistribution(allAssets.map((asset) => asset.department)), [allAssets]);
  const statusRows = useMemo(
    () => analysisDistribution(allAssets.map((asset) => STATUS_OPTIONS.find((item) => item.value === asset.status)?.label || asset.status)),
    [allAssets]
  );
  const platformRows = useMemo(
    () => analysisViewKey === "quality" ? analysisDistribution(assets.map((asset) => {
      const { summary, hardware } = assetHardwareContext(asset);
      return firstText(summary.platform, getRecord(hardware.os).platform, "未采集");
    }), "未采集") : [],
    [analysisViewKey, assets]
  );
  const issueGroupRows = useMemo(() => analysisDistribution(issues.map((issue) => issueGroup(issue.type))), [issues]);
  const valueSummary = useMemo(() => analysisViewKey === "value" ? assetValueSummary(allAssets, settingsQuery.data) : null, [analysisViewKey, allAssets, settingsQuery.data]);
  const openDrillDown = (title: string, rows: Asset[]) => setDrillDown({ title, assets: rows });
  const openAnalysisAsset = (asset: Asset, candidates?: Asset[]) => {
    setDetailAssets(candidates?.length ? candidates : (drillDown?.assets.length ? drillDown.assets : assets));
    setDetailAsset(asset);
    setDrillDown(null);
  };
  const analysisAssetLink = (asset: Asset, candidates?: Asset[]) => (
    <Button type="link" className="npcink-v3-link" onClick={() => openAnalysisAsset(asset, candidates)}>
      {asset.assetNumber || asset.name || asset.uuid}
    </Button>
  );
  const detailAssetIndex = detailAsset ? detailAssets.findIndex((asset) => asset.uuid === detailAsset.uuid) : -1;
  const previousDetailAsset = detailAssetIndex > 0 ? detailAssets[detailAssetIndex - 1] : undefined;
  const nextDetailAsset = detailAssetIndex >= 0 && detailAssetIndex < detailAssets.length - 1 ? detailAssets[detailAssetIndex + 1] : undefined;
  const collectionRows = useMemo(
    () => analysisViewKey !== "summary" ? [] : assets.map((asset) => ({ asset, band: collectionAgeBand(asset, analysisNow), days: collectionAgeDays(asset, analysisNow) })),
    [analysisViewKey, analysisNow, assets]
  );
  const attentionRows = collectionRows.filter((row) => row.days === null || row.days > 30);
  const completenessRows = useMemo<AssetCompletenessRow[]>(() => analysisViewKey !== "quality" ? [] : assets
    .map((asset) => ({ asset, missing: asset.missingFields ?? [] }))
    .filter((row) => row.missing.length > 0)
    .sort((a, b) => a.asset.assetNumber.localeCompare(b.asset.assetNumber, "zh-CN")), [analysisViewKey, assets]);
  const completenessFieldRows = useMemo(() => {
    const fields = new Map<string, number>();
    completenessRows.forEach((row) => row.missing.forEach((field) => fields.set(field, (fields.get(field) || 0) + 1)));
    return Array.from(fields, ([label, missing]) => ({
      label,
      value: missing,
      meta: `${missing} 台缺失`,
    })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "zh-CN"));
  }, [completenessRows]);
  const visibleCompletenessRows = selectedMissingField
    ? completenessRows.filter((row) => row.missing.includes(selectedMissingField))
    : completenessRows;
  const exportAnalysisCsv = (collection = false) => {
    if (!canExportAnalysis) return;
    let filename = `设备分析-${analysisViewKey}-${formatDateInput(new Date().toISOString())}.csv`;
    let rows: string[][];
    if (showRenewal) {
      filename = `设备分析-renewal-${formatDateInput(new Date().toISOString())}.csv`;
      rows = [["资产编号", "资产名称", "部门", "状态", "候选依据", "采购价", "账面净值（估算）"],
        ...matchedHardwareQueryItems.map(({ asset, candidate }) => [asset.assetNumber, asset.name, asset.department,
          statusLabel(asset.status), candidate!.reasons.join("、"), String(asset.purchasePrice), String(candidate!.residual ?? "")])];
    } else if (analysisViewKey === "query" && hardwareInventoryKey === "devices") {
      rows = [["使用人", "部门", "资产编号", "资产名称", "显卡", "CPU", "内存GB", "硬盘GB", "状态", "最后采集"], ...matchedHardwareQueryItems.map((item) => [item.asset.ownerName, item.asset.department, item.asset.assetNumber, item.asset.name, item.graphics, item.cpu, item.memoryGb ? String(Number(item.memoryGb.toFixed(1))) : "", item.diskGb ? String(Number(item.diskGb.toFixed(1))) : "", statusLabel(item.asset.status), item.asset.latestObservation?.observedAt || ""])];
    } else if (analysisViewKey === "query") {
      const category = HARDWARE_INVENTORY_OPTIONS.find((item) => item.key === hardwareInventoryKey)?.label || "硬件";
      rows = [["分类", "型号或容量", "补充信息", "部件数量", "设备数量", "设备占比"], ...visibleHardwareInventoryRows.map((row) => [category, row.label, row.detail, String(row.componentCount), String(row.assetCount), `${row.percent.toFixed(1)}%`])];
      filename = `设备分析-硬件盘点-${category}-${formatDateInput(new Date().toISOString())}.csv`;
    } else if (collection) {
      filename = `设备分析-采集状态-${formatDateInput(new Date().toISOString())}.csv`;
      rows = [["资产编号", "资产名称", "部门", "采集状态", "距今天数", "最后采集"], ...collectionRows.map((row) => [row.asset.assetNumber, row.asset.name, row.asset.department, COLLECTION_BAND_META[row.band].label, row.days === null ? "" : String(row.days), row.asset.latestObservation?.observedAt || ""])];
    } else if (analysisViewKey === "quality") {
      rows = [["资产编号", "资产名称", "部门", "缺失项目"], ...visibleCompletenessRows.map((row) => [row.asset.assetNumber, row.asset.name, row.asset.department, row.missing.join("、")])];
    } else if (analysisViewKey === "value") {
      rows = [["资产编号", "资产名称", "类型", "部门", "采购价", "二手市场价", "账面净值（估算）"], ...allAssets.map((asset) => [asset.assetNumber, asset.name, assetTypeLabel(asset.assetType), asset.department, String(asset.purchasePrice || 0), String(asset.secondHandMarketValue || 0), String(effectiveFinancialResidualValue(asset, settingsQuery.data) ?? "")])];
    } else {
      rows = [["资产编号", "资产名称", "类型", "部门", "状态", "最后采集"], ...allAssets.map((asset) => [asset.assetNumber, asset.name, assetTypeLabel(asset.assetType), asset.department, statusLabel(asset.status), asset.latestObservation?.observedAt || ""])];
      filename = `设备分析-管理摘要-${formatDateInput(new Date().toISOString())}.csv`;
    }
    downloadCsvFile(filename, rows.map((row) => row.map(csvCell).join(",")).join("\n"));
  };

  return (
    <div className="npcink-v3-analysis-workspace">
      <div className="npcink-v3-section-header">
        <div>
          <Title level={3}>资产盘点</Title>
          <Text type="secondary">统计未归档资产。采集状态仅包含电脑。</Text>
        </div>
        <div className="npcink-v3-analysis-actions">
          <select aria-label="盘点视图" value={analysisViewKey} onChange={(event) => setView(event.target.value as AnalysisViewKey)}>
            <option value="summary">盘点概览</option>
            <optgroup label="专项核对">
              <option value="quality">资料缺项</option>
              <option value="query">硬件盘点</option>
              <option value="value">价值概览</option>
            </optgroup>
          </select>
          <Button disabled={!canExportAnalysis} onClick={() => exportAnalysisCsv()}>导出当前分析</Button>
        </div>
      </div>
      {missingProjection ? <Alert type="error" showIcon message="盘点数据不完整，请刷新后重试。" /> : null}
      {assetsQuery.error instanceof AssetBatchLimitError ? (
        <Alert type="warning" showIcon message="资产数量超过当前分析上限" description={assetsQuery.error.message} />
      ) : assetsQuery.isError ? (
        <Alert type="error" showIcon message="分析数据加载失败" action={<Button onClick={() => assetsQuery.refetch()}>重试</Button>} />
      ) : null}
      <div className="npcink-v3-simple-kpis" aria-label="电脑资产概览">
        {[
          { label: "电脑总数", value: assets.length },
          { label: "已接入采集", value: connectedCount },
          ...(analysisViewKey === "summary" ? [{ label: "暂无采集记录", value: assets.length - connectedCount }, { label: "超过 30 天未采集", value: attentionRows.filter((row) => row.days !== null).length }] : []),
          ...(analysisViewKey === "quality" ? [{ label: "发现的问题", value: issues.length }, { label: "重复风险组", value: duplicateRiskGroups }] : []),
        ].map((item) => (
          <div key={item.label}>
            <span>{item.label}</span>
            <strong>{assetsQuery.isLoading || assetsQuery.isError ? "-" : item.value}</strong>
          </div>
        ))}
      </div>
      {needsSettings && settingsQuery.isError ? (
        <Alert type="error" showIcon message="分析参数加载失败" action={<><Button onClick={() => settingsQuery.refetch()}>重试</Button>{showRenewal ? <Button onClick={() => setHardwareInventoryKey("devices")}>返回设备明细</Button> : null}</>} />
      ) : null}
      {assetsQuery.isLoading || (needsSettings && settingsQuery.isLoading) ? (
        <div role="status">正在加载分析数据…</div>
      ) : null}
      {analysisContentReady ? <Spin spinning={analysisLoading}>
      {analysisViewKey === "summary" ? (
        <div className="npcink-v3-analysis-grid">
          <ChangesExport assets={assets} disabled={!canExportAnalysis} />
          <CollectionHealthView rows={attentionRows} assetsCount={assets.length} assetLink={analysisAssetLink} formatDate={formatDate}
            onExport={() => exportAnalysisCsv(true)} canExport={canExportAnalysis} />
          <section className="npcink-v3-analysis-panel"><Title level={4}>全部资产部门分布</Title><Text type="secondary">统计 {allAssets.length} 条未归档电脑和自定义资产。</Text><AnalysisDistribution rows={departmentRows} onSelect={(row) => openDrillDown(`${row.label}资产`, allAssets.filter((asset) => (asset.department.trim() || "未填写") === row.label))} /></section>
          <section className="npcink-v3-analysis-panel"><Title level={4}><HelpLabel label="全部资产状态" description="与左侧部门分布使用相同口径。" /></Title><AnalysisDistribution rows={statusRows} onSelect={(row) => openDrillDown(`${row.label}资产`, allAssets.filter((asset) => (STATUS_OPTIONS.find((item) => item.value === asset.status)?.label || asset.status) === row.label))} /></section>
        </div>
      ) : null}
      {analysisViewKey === "query" ? (
        <HardwareQueryView
          assetsCount={assets.length}
          query={hardwareQuery}
          matchedItems={matchedHardwareQueryItems}
          departmentOptions={hardwareDepartmentOptions}
          graphicsOptions={hardwareGraphicsOptions}
          cpuOptions={hardwareCpuOptions}
          inventoryKey={hardwareInventoryKey}
          visibleRows={visibleHardwareInventoryRows}
          search={hardwareInventorySearch}
          onSearchChange={setHardwareInventorySearch}
          onInventoryKeyChange={(key) => { setHardwareInventoryKey(key); setHardwareInventorySearch(""); }}
          loading={assetsQuery.isLoading || assetsQuery.isFetching}
          onQueryChange={(updater) => setHardwareQuery(updater)}
          onReset={() => { setHardwareQuery(createEmptyHardwareQuery()); setHardwareInventorySearch(""); }}
          onOpenDrillDown={openDrillDown}
          onOpenAsset={openAnalysisAsset}
          assetLink={analysisAssetLink}
          statusLabel={statusLabel}
          formatDate={formatDate}
        />
      ) : null}
      {analysisViewKey === "quality" ? (
        <DataQualityView
          completenessRows={visibleCompletenessRows}
          completenessFieldRows={completenessFieldRows}
          platformRows={platformRows}
          issueGroupRows={issueGroupRows}
          visibleIssues={visibleIssues}
          groupOptions={groupOptions}
          typeOptions={typeOptions}
          selectedGroup={selectedGroup}
          selectedType={selectedType}
          assetsError={Boolean(assetsQuery.isError)}
          loading={assetsQuery.isLoading || assetsQuery.isFetching}
          assetLink={analysisAssetLink}
          selectedMissingField={selectedMissingField}
          onMissingFieldChange={setSelectedMissingField}
          onGroupChange={(value) => {
            setSelectedGroup(value);
            setSelectedType(undefined);
          }}
          onTypeChange={setSelectedType}
        />
      ) : null}
      {valueSummary ? (
        <ValueOverviewView {...valueSummary} totalCount={allAssets.length} formatMoney={formatMoney} />
      ) : null}
      </Spin> : null}
      <Modal
        title={drillDown?.title || "分析下钻"}
        open={Boolean(drillDown)}
        onCancel={() => setDrillDown(null)}
        footer={null}
        width="min(900px, calc(100vw - 40px))"
        destroyOnHidden
      >
        <Table
          rowKey="uuid"
          size="middle"
          dataSource={drillDown?.assets || []}
          pagination={{ defaultPageSize: 10, responsive: true, showTotal: (total) => `共 ${total} 条` }}
          columns={[
            { title: "资产", render: (_, asset) => analysisAssetLink(asset) },
            { title: "名称", dataIndex: "name" },
            { title: "部门", dataIndex: "department", width: 140 },
            { title: "状态", dataIndex: "status", width: 100, render: statusLabel },
            { title: "最后采集", width: 180, render: (_, asset) => formatDate(asset.latestObservation?.observedAt) },
          ]}
        />
      </Modal>
      <DeferredPanel open={Boolean(detailAsset)}>
      <DetailDrawer
        uuid={detailAsset?.uuid || null}
        open={Boolean(detailAsset)}
        initialAsset={detailAsset}
        departmentOptions={normalizeDepartmentList(settingsQuery.data?.departments || [])}
        readOnly
        previousAsset={previousDetailAsset}
        nextAsset={nextDetailAsset}
        navigationLabel={detailAssetIndex >= 0 ? `当前筛选结果第 ${detailAssetIndex + 1} / ${detailAssets.length} 台` : undefined}
        onNavigate={setDetailAsset}
        onClose={() => setDetailAsset(null)}
        onArchive={() => undefined}
      />
      </DeferredPanel>
    </div>
  );
};
