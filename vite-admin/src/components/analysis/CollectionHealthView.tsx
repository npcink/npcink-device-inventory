import { Button, Empty, Table, Tag, Typography } from "antd";
import type { ReactNode } from "react";
import type { Asset } from "@/type/v3";
import { COLLECTION_BAND_META } from "./analysisTypes";

const { Title } = Typography;

interface CollectionRow { asset: Asset; band: keyof typeof COLLECTION_BAND_META; days: number | null }

export interface CollectionHealthViewProps {
  rows: CollectionRow[];
  assetsCount: number;
  onExport: () => void;
  canExport: boolean;
  assetLink: (asset: Asset, candidates?: Asset[]) => ReactNode;
  formatDate: (value?: string) => string;
}

export const CollectionHealthView = ({ rows, assetsCount, assetLink, formatDate, onExport, canExport }: CollectionHealthViewProps) => (
  <section className="npcink-v3-analysis-panel is-wide">
    <div className="npcink-v3-analysis-panel-head">
      <Title level={4}>采集待核对（{rows.length} 台）</Title>
      <Button type="link" disabled={!canExport} onClick={onExport}>导出全部电脑采集状态</Button>
    </div>
    <Table<CollectionRow>
      rowKey={(row) => row.asset.uuid}
      size="middle"
      dataSource={rows}
      scroll={{ x: 760 }}
      pagination={{ defaultPageSize: 10, responsive: true, showTotal: (total) => `共 ${total} 条` }}
      columns={[
        { title: "资产", render: (_value, row) => assetLink(row.asset) },
        { title: "部门", render: (_value, row) => row.asset.department || "-", width: 150 },
        { title: "采集状态", width: 140, render: (_value, row) => <Tag color={COLLECTION_BAND_META[row.band].color}>{COLLECTION_BAND_META[row.band].label}</Tag> },
        { title: "距今", width: 120, render: (_value, row) => row.days === null ? "—" : `${row.days} 天` },
        { title: "最后采集", width: 180, render: (_value, row) => formatDate(row.asset.latestObservation?.observedAt) },
      ]}
      locale={{ emptyText: <Empty description={assetsCount ? "所有电脑最近 30 天内均有采集" : "暂无电脑资产"} /> }}
    />
  </section>
);
