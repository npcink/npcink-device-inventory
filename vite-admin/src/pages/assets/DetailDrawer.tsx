import { fetchAssetComparison } from "@/services/assetComparison";
import { describeChange } from "@/pages/shared/hardwareChanges";
import {
  createAssetEvent,
  getAsset,
  getAssetIdentities,
  getAssetObservations,
} from "@/services/v3";
import type { Asset, AssetEventInput, AssetIdentity, AssetObservation, JsonRecord } from "@/type/v3";
import { assetHardwareContext, firstText, formatBytes, hardwareMemoryBytes } from "@/utils/hardwareFacts";
import { ChangeWorkspace } from "@/pages/events/ChangeWorkspace";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateAssetViews } from "@/pages/shared/cache";
import { Alert, Button, Checkbox, Collapse, Empty, Grid, Modal, Space, Table, Tabs, Tag, Typography, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Fragment, useMemo, useState } from "react";
import { AssetSettingsPanel } from "@/pages/assets/AssetSettingsPanel";
import { CustomAssetDetail } from "@/pages/assets/CustomAssetDetail";
import { ManualRecordModal } from "@/pages/assets/ManualRecordModal";
import {
  fieldSourceCellClassName,
  fieldSourceRows,
  hardwareDetailSections,
  groupDetailSections,
  visibleDetailSections,
  renderJsonBlock,
} from "@/pages/shared/detail";
import {
  assetPurchaseRecord,
  effectiveFinancialResidualValue,
  isComputerAsset,
} from "@/pages/shared/finance";
import {
  PlatformMark,
  assetTypeLabel,
  compactJson,
  fieldText,
  formatDate,
  formatDateOnly,
  formatLedgerDate,
  formatHardwareHeroText,
  formatMoney,
  resolvePlatformVisual,
  statusLabel,
  statusColor,
} from "@/pages/shared/presentation";

const { Text } = Typography;

export interface DetailDrawerProps {
  uuid: string | null;
  open: boolean;
  initialAsset?: Asset | null;
  departmentOptions?: string[];
  onClose: () => void;
  onArchive: (asset: Asset) => void;
  readOnly?: boolean;
  previousAsset?: Asset;
  nextAsset?: Asset;
  navigationLabel?: string;
  onNavigate?: (asset: Asset) => void;
}

const DetailDrawerContent = ({
  uuid,
  open,
  initialAsset = null,
  departmentOptions = [],
  onClose,
  onArchive,
  readOnly = false,
  previousAsset,
  nextAsset,
  navigationLabel,
  onNavigate,
}: DetailDrawerProps) => {
  const queryClient = useQueryClient();
  const [manualRecordOpen, setManualRecordOpen] = useState(false);
  const [activeDetailKey, setActiveDetailKey] = useState("processor");
  const [showEmptyDetailFields, setShowEmptyDetailFields] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [panel, setPanel] = useState<"debug" | "edit" | null>(null);
  const [debugPanels, setDebugPanels] = useState<string[]>([]);
  const [observationPage, setObservationPage] = useState(1);
  const enabled = Boolean(uuid && open);
  const assetQuery = useQuery(["v3-asset", uuid], () => getAsset(uuid || ""), {
    enabled,
    initialData: initialAsset || undefined,
    initialDataUpdatedAt: 0,
  });
  const asset = assetQuery.data || null;
  const comparison = useQuery(["v3-asset-comparison", asset?.id], ({ signal }) => fetchAssetComparison(asset!.id, signal), {
    enabled: enabled && isComputerAsset(asset) && asset?.status !== "deleted" && activeTab === "overview",
    retry: false,
  });
  const debugEnabled = enabled && isComputerAsset(asset) && panel === "debug";
  const identitiesQuery = useQuery(
    ["v3-asset-identities", uuid],
    () => getAssetIdentities(uuid || ""),
    { enabled: debugEnabled && debugPanels.includes("identities") }
  );
  const observationsQuery = useQuery(
    ["v3-asset-observations", uuid, observationPage],
    () => getAssetObservations(uuid || "", observationPage, 20),
    { enabled: debugEnabled && debugPanels.includes("observations") }
  );
  const observations = observationsQuery.data?.data || [];
  const hardwareContext = assetHardwareContext(asset);
  const summary = hardwareContext.summary;
  const extracted = hardwareContext.extracted;
  const platformVisual = resolvePlatformVisual(
    extracted.platform,
    extracted.cpu,
    extracted.deviceModel,
    summary.os_label
  );
  const sourceRows = useMemo(
    () => (asset ? fieldSourceRows(asset, hardwareContext) : []),
    [asset, hardwareContext]
  );
  const allDetailSections = useMemo(
    () => (asset ? groupDetailSections(hardwareDetailSections(asset, hardwareContext)) : []),
    [asset, hardwareContext]
  );
  const detailSections = useMemo(
    () => visibleDetailSections(allDetailSections, showEmptyDetailFields),
    [allDetailSections, showEmptyDetailFields]
  );
  const activeDetailSection =
    detailSections.find((section) => section.key === activeDetailKey) ||
    detailSections.find((section) => section.key === "processor") ||
    detailSections[0];
  const detailTableRows = useMemo(() => {
    const rows = activeDetailSection?.rows || [];
    return rows.flatMap((row, index) => {
      const entry = { ...row, sequence: index + 1, groupHeader: false };
      if (!row.group || row.group === rows[index - 1]?.group) return [entry];
      return [{ ...row, key: `group-${row.key}`, attribute: row.group, value: "", sequence: 0, groupHeader: true }, entry];
    });
  }, [activeDetailSection]);
  const purchaseRecord = asset ? assetPurchaseRecord(asset) : {};
  const purchaseDate = firstText(purchaseRecord.order_time);
  const purchasePrice = Number(asset?.purchasePrice || 0);
  const secondHandMarketValue = Number(asset?.secondHandMarketValue || 0);
  const financialResidualValue = asset ? effectiveFinancialResidualValue(asset) : null;
  const hasPurchasePrice = purchasePrice > 0;
  const createEventMutation = useMutation(
    (input: AssetEventInput) => createAssetEvent(uuid || "", input),
    {
      onSuccess: () => {
        setManualRecordOpen(false);
        queryClient.invalidateQueries(["v3-events"]);
        message.success("手动记录已添加");
      },
    }
  );

  const handleAssetUpdated = (updated: Asset) => {
    queryClient.setQueryData(["v3-asset", updated.uuid], updated);
    invalidateAssetViews(queryClient);
  };

  const identityColumns: ColumnsType<AssetIdentity> = [
    { title: "类型", dataIndex: "identityType", width: 130 },
    { title: "值", dataIndex: "identityValue" },
    {
      title: "主标识",
      dataIndex: "isPrimary",
      width: 90,
      render: (isPrimary: boolean) => (isPrimary ? <Tag color="blue">主</Tag> : "-"),
    },
    {
      title: "置信度",
      dataIndex: "confidence",
      width: 92,
      render: (value: number) => `${Number(value).toFixed(0)}%`,
    },
    { title: "来源", dataIndex: "source", width: 100 },
  ];

  const observationColumns: ColumnsType<AssetObservation> = [
    { title: "来源", dataIndex: "source", width: 100 },
    { title: "采集时间", dataIndex: "observedAt", width: 180, render: formatDate },
    { title: "接收时间", dataIndex: "receivedAt", width: 180, render: formatDate },
    {
      title: "摘要",
      dataIndex: "summary",
      render: (summary: JsonRecord) => (
        <Space direction="vertical" size={2}>
          <Text>{fieldText(summary.device_model || summary.hostname)}</Text>
          <Text type="secondary">{compactJson(summary)}</Text>
        </Space>
      ),
    },
  ];

  const { sm: wideDetail } = Grid.useBreakpoint();
  const detailActions = (
    <Space>
      <Button type="text" onClick={() => setPanel("debug")}>技术信息</Button>
      {!readOnly && <Button onClick={() => setPanel("edit")}>编辑资产</Button>}
    </Space>
  );

  return (
    <Modal
      title={isComputerAsset(asset) ? "电脑资产详情" : "自定义资产详情"}
      open={open}
      onCancel={onClose}
      footer={null}
      width={readOnly ? "min(780px, calc(100vw - 32px))" : (isComputerAsset(asset) ? "min(840px, calc(100vw - 32px))" : "min(860px, calc(100vw - 32px))")}
      className="npcink-v3-detail-modal"
      destroyOnHidden
    >
      {assetQuery.isError ? (
        <Alert type="error" showIcon message="资产详情加载失败" action={<Button onClick={() => assetQuery.refetch()}>重试</Button>} />
      ) : null}
      {assetQuery.isError ? null : assetQuery.isLoading ? (
        <Table loading pagination={false} showHeader={false} />
      ) : asset && !isComputerAsset(asset) ? (
        <CustomAssetDetail
          asset={asset}
          onUpdated={handleAssetUpdated}
          departmentOptions={departmentOptions}
          onArchive={onArchive}
          readOnly={readOnly}
        />
      ) : asset ? (
        <Space direction="vertical" size={12} className="npcink-v3-detail-stack">
          {readOnly && navigationLabel ? (
            <div className="npcink-v3-detail-navigation">
              <Text type="secondary">{navigationLabel}</Text>
              <Space.Compact>
                <Button disabled={!previousAsset} onClick={() => previousAsset && onNavigate?.(previousAsset)}>上一台</Button>
                <Button disabled={!nextAsset} onClick={() => nextAsset && onNavigate?.(nextAsset)}>下一台</Button>
              </Space.Compact>
            </div>
          ) : null}
          <div className="npcink-v3-device-hero">
            <div className="npcink-v3-device-brand">
              <PlatformMark visual={platformVisual} variant="hero" />
              <strong>{platformVisual.label}</strong>
            </div>
            <div>
              <div className="npcink-v3-device-title">
                <h3>{asset.name || asset.ownerName || "未命名资产"}</h3>
                <code>{asset.assetNumber || "-"}</code>
                <Tag color={statusColor[asset.status]}>{statusLabel(asset.status)}</Tag>
              </div>
              <p>
                {firstText(extracted.deviceModel, extracted.baseboard, formatHardwareHeroText(extracted.cpu, summary, hardwareContext.manualHardware, assetTypeLabel(asset.assetType)))}
              </p>
              <div className="npcink-v3-device-meta">
                <span>部门：{asset.department || "-"}</span>
                {asset.ownerName && asset.name ? <span>使用人：{asset.ownerName}</span> : null}
                <span>采集：{formatDate(asset.latestObservation?.observedAt)}</span>
              </div>
            </div>
          </div>
          <div className="npcink-v3-detail-finance-summary" aria-label="资产财务摘要">
            <div><span>购置日期</span><strong>{purchaseDate ? formatDateOnly(purchaseDate) : "未登记"}</strong></div>
            <div><span>采购价</span><strong>{hasPurchasePrice ? formatMoney(purchasePrice) : "未登记"}</strong></div>
            <div><span>二手市场价</span><strong>{secondHandMarketValue > 0 ? formatMoney(secondHandMarketValue) : "未登记"}</strong></div>
            <div className="is-emphasis">
              <span className="npcink-v3-finance-label">
                登记净值
              </span>
              <strong>{financialResidualValue === null ? "暂无法确定" : formatMoney(financialResidualValue)}</strong>
            </div>
          </div>
          {!wideDetail && <div style={{ textAlign: "right" }}>{detailActions}</div>}
          <Tabs
            tabBarExtraContent={wideDetail ? detailActions : undefined}
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
            {
              key: "overview",
              label: "设备概览",
              children: (
                <Space direction="vertical" size={12} className="npcink-v3-detail-stack">
                  {asset.status !== "deleted" ? (
                    <div>
                      <Text strong>最近两次采集对比</Text>
                      {comparison.isError ? <Alert type="error" message="硬件变化加载失败" action={<Button onClick={() => comparison.refetch()}>重试</Button>} /> :
                        !comparison.data ? <Text type="secondary"> 正在核对…</Text> :
                        comparison.data.observations.length < 2 ? <Text type="secondary"> 采集记录不足两次</Text> : <>
                          <div><Text type="secondary">{formatDate(comparison.data.observations[1].observedAt)} → {formatDate(comparison.data.observations[0].observedAt)}</Text></div>
                          {!comparison.data.compared.length ? "两次采集没有可比字段" : !comparison.data.changes.length ? "可比字段未发现变化" :
                            comparison.data.changes.map(describeChange).map(diff => <div key={diff.field}>{diff.field}：{diff.before} → {diff.after}</div>)}
                        </>}
                    </div>
                  ) : null}
                  <div className="npcink-v3-hardware-grid">
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">CPU 型号</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(extracted.cpu)}</strong>
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">显卡型号</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(extracted.graphics)}</strong>
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">计算机型号</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(extracted.deviceModel)}</strong>
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">主板型号</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(extracted.baseboard)}</strong>
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">内存信息</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(hardwareContext.manualHardware.memory || formatBytes(hardwareMemoryBytes(asset)))}</strong>
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">显示器</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(extracted.display)}</strong>
                      {extracted.displayModel && <span className="npcink-v3-hardware-meta">{extracted.displayModel}</span>}
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">存储信息</span>
                      <strong className="npcink-v3-hardware-value">{fieldText(extracted.primaryDisk || hardwareContext.manualHardware.disk || formatBytes(summary.disk_bytes))}</strong>
                    </div>
                    <div className="npcink-v3-hardware-card">
                      <span className="npcink-v3-hardware-label">添加时间</span>
                      <strong className="npcink-v3-hardware-value">{formatLedgerDate(asset.createdAt)}</strong>
                    </div>
                  </div>
                </Space>
              ),
            },
            {
              key: "identities",
              label: "完整配置",
              children: (
                <Space direction="vertical" size={12} className="npcink-v3-detail-stack">
                  <div className="npcink-v3-spec-heading">
                    <strong>{activeDetailSection?.label || "完整配置"}</strong>
                    <Checkbox checked={showEmptyDetailFields} onChange={(event) => setShowEmptyDetailFields(event.target.checked)}>
                      显示空字段
                    </Checkbox>
                  </div>
                  <div className="npcink-v3-spec-layout">
                    <div className="npcink-v3-spec-nav">
                      {detailSections.map((section) => (
                        <button
                          key={section.key}
                          type="button"
                          aria-pressed={section.key === activeDetailSection?.key}
                          onClick={() => setActiveDetailKey(section.key)}
                        >
                          {section.label}
                        </button>
                      ))}
                    </div>
                    <Table
                      rowKey="key"
                      size="small"
                      className="npcink-v3-spec-table"
                      tableLayout="fixed"
                      rowClassName={(row) => row.groupHeader ? "npcink-v3-spec-group" : ""}
                      columns={[
                        {
                          title: "序号",
                          width: 64,
                          render: (_value, row) => row.groupHeader ? <strong>{row.attribute}</strong> : row.sequence,
                          onCell: (row) => row.groupHeader ? { colSpan: 3 } : {},
                        },
                        {
                          title: "属性",
                          dataIndex: "attribute",
                          width: "32%",
                          onCell: (row) => row.groupHeader ? { colSpan: 0 } : {},
                        },
                        {
                          title: "配置",
                          dataIndex: "value",
                          onCell: (row) => row.groupHeader ? { colSpan: 0 } : {},
                        },
                      ]}
                      dataSource={detailTableRows}
                      pagination={false}
                      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无该分类信息" /> }}
                    />
                  </div>
                </Space>
              ),
            },
            {
              key: "history",
              label: "变更历史",
              children: activeTab === "history" ? <ChangeWorkspace uuid={asset.uuid} onAdd={readOnly || asset.status === "deleted" ? undefined : () => setManualRecordOpen(true)} /> : null,
            },
            ]}
          />
          <Modal title="技术信息" open={panel === "debug"} width={780} footer={null} onCancel={() => setPanel(null)} destroyOnHidden>
                <Collapse
                  size="small"
                  activeKey={debugPanels}
                  onChange={(keys) => setDebugPanels(Array.isArray(keys) ? keys : [keys])}
                  items={[
                    {
                      key: "identities",
                      label: identitiesQuery.isSuccess ? `身份标识 ${identitiesQuery.data.length}` : "身份标识",
                      children: (
                        <Space direction="vertical" className="npcink-v3-detail-stack">
                          {identitiesQuery.isError ? <Alert type="error" showIcon message="身份标识加载失败" action={<Button onClick={() => identitiesQuery.refetch()}>重试</Button>} /> : null}
                          <Table
                            rowKey="id"
                            size="small"
                            columns={identityColumns}
                            dataSource={identitiesQuery.isError ? [] : identitiesQuery.data || []}
                            loading={identitiesQuery.isFetching}
                            pagination={false}
                            locale={{ emptyText: identitiesQuery.isError ? null : "暂无身份标识" }}
                          />
                        </Space>
                      ),
                    },
                    {
                      key: "sources",
                      label: "字段来源对照",
                      children: (
                        <div className="npcink-v3-field-source">
                          <div className="npcink-v3-field-source-head">
                            <Text strong>字段来源对照</Text>
                            <Text type="secondary">标准字段、手动硬件字段和最新采集字段并排查看。</Text>
                          </div>
                          <div className="npcink-v3-field-source-grid">
                            <strong>字段</strong>
                            <strong>标准字段</strong>
                            <strong>手动字段</strong>
                            <strong>最新采集</strong>
                            {sourceRows.map((row) => (
                              <Fragment key={row.key}>
                                <span className={fieldSourceCellClassName(row.label, "label")}>{row.label}</span>
                                <span className={fieldSourceCellClassName(row.standard, "standard", row)}>{row.standard}</span>
                                <span className={fieldSourceCellClassName(row.manual, "manual", row)}>{row.manual}</span>
                                <span className={fieldSourceCellClassName(row.latest, "latest", row)}>{row.latest}</span>
                              </Fragment>
                            ))}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "metadata",
                      label: "资产扩展信息",
                      children: renderJsonBlock(asset.metadata),
                    },
                    {
                      key: "observations",
                      label: observationsQuery.isSuccess ? `采集记录 ${observationsQuery.data.pagination.totalItems} 条` : "采集记录",
                      children: (
                        <Space direction="vertical" className="npcink-v3-detail-stack">
                          {observationsQuery.isError ? <Alert type="error" showIcon message="采集记录加载失败" action={<Button onClick={() => observationsQuery.refetch()}>重试</Button>} /> : null}
                          <Table
                            key={observationPage}
                            rowKey="id"
                            size="small"
                            columns={observationColumns}
                            dataSource={observationsQuery.isError ? [] : observations}
                            loading={observationsQuery.isFetching}
                            locale={{ emptyText: observationsQuery.isError ? null : "暂无采集记录" }}
                            pagination={{
                              current: observationPage,
                              pageSize: 20,
                              total: observationsQuery.data?.pagination.totalItems || 0,
                              showSizeChanger: false,
                              showTotal: (total) => `共 ${total} 条`,
                              onChange: setObservationPage,
                            }}
                            expandable={{
                              expandedRowRender: (observation) => (
                                <Collapse
                                  size="small"
                                  items={[
                                    {
                                      key: "hardware",
                                      label: "硬件明细",
                                      children: renderJsonBlock(observation.hardware),
                                    },
                                    {
                                      key: "raw",
                                      label: "原始数据",
                                      children: renderJsonBlock(observation.raw),
                                    },
                                  ]}
                                />
                              ),
                            }}
                          />
                        </Space>
                      ),
                    },
                  ]}
                />
          </Modal>
          {!readOnly && <Modal className="npcink-v3-asset-form-modal" title="编辑资产" open={panel === "edit"} width={760} footer={null} onCancel={() => setPanel(null)} destroyOnHidden>
                <AssetSettingsPanel
                  asset={asset}
                  departmentOptions={departmentOptions}
                  onUpdated={(updated) => { handleAssetUpdated(updated); setPanel(null); }}
                  onArchive={onArchive}
                />
          </Modal>}
          {!readOnly ? (
            <ManualRecordModal
              open={manualRecordOpen}
              asset={asset}
              loading={createEventMutation.isLoading}
              onClose={() => setManualRecordOpen(false)}
              onSubmit={(values) => createEventMutation.mutateAsync(values)}
            />
          ) : null}
        </Space>
      ) : (
        <Empty description="未找到资产" />
      )}
    </Modal>
  );
};

// Remount local navigation and searches when switching assets or reopening details.
export const DetailDrawer = (props: DetailDrawerProps) => (
  <DetailDrawerContent key={`${props.uuid || "none"}:${props.open}`} {...props} />
);
