import { getEvents } from "@/services/v3";
import type { AssetEvent } from "@/type/v3";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Empty, Input, Segmented, Table, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo, useState } from "react";
import {
  changeActorName,
  changeAssetLabelParts,
  changeContentText,
  changeTypeLabel,
} from "@/pages/shared/events";
import { formatLedgerDate } from "@/pages/shared/presentation";

const { Text } = Typography;

export const ChangeWorkspace = () => {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [eventMode, setEventMode] = useState<"all" | "manual" | "auto">("all");
  const queryParams = useMemo(
    () => ({ page, pageSize, search, eventMode: eventMode === "all" ? undefined : eventMode }),
    [eventMode, page, pageSize, search]
  );
  const eventsQuery = useQuery(["v3-events", queryParams], () => getEvents(queryParams), {
    keepPreviousData: true,
  });
  const events = eventsQuery.data?.data || [];
  const pagination = eventsQuery.data?.pagination;

  const columns: ColumnsType<AssetEvent> = [
    {
      title: "序号",
      width: 96,
      render: (_value, _event, index) => {
        const total = pagination?.totalItems || 0;
        return total ? total - ((page - 1) * pageSize + index) : index + 1;
      },
    },
    {
      title: "姓名",
      width: 160,
      render: (_, event) => (
        <span>{changeActorName(event)}</span>
      ),
    },
    {
      title: "类型",
      width: 140,
      render: (_, event) => changeTypeLabel(event),
    },
    {
      title: "内容",
      render: (_, event) => <Text className="npcink-v3-change-content">{changeContentText(event)}</Text>,
    },
    {
      title: "关联资产（当前）",
      width: 260,
      render: (_, event) => {
        const asset = changeAssetLabelParts(event.asset);
        return (
          <span>
            <span>{asset.name}</span>
            {asset.suffix ? <div className="npcink-v3-change-content">{asset.suffix}</div> : null}
          </span>
        );
      },
    },
    {
      title: "日期",
      dataIndex: "createdAt",
      width: 190,
      render: formatLedgerDate,
    },
  ];

  return (
    <div className="npcink-v3-section">
      <div className="npcink-v3-change-layout">
        <div className="npcink-v3-change-actions">
          <Segmented<"all" | "manual" | "auto">
            aria-label="变更来源"
            value={eventMode}
            options={[{label: "全部", value: "all"}, {label: "后台 / 手动", value: "manual"}, {label: "采集 / 系统", value: "auto"}]}
            onChange={(value) => {
              setPage(1);
              setEventMode(value);
            }}
          />
        </div>
        <div className="npcink-v3-change-filters">
          <Input.Search
            allowClear
            placeholder="搜索资产、字段或说明"
            onSearch={(value) => {
              setPage(1);
              setSearch(value);
            }}
            className="npcink-v3-search"
          />
        </div>
      </div>
      {eventsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="变更记录加载失败"
          description="当前内容不是空数据，请重试获取真实记录。"
          action={<Button onClick={() => eventsQuery.refetch()}>重试</Button>}
        />
      ) : null}
      <Table
        rowKey="id"
        size="middle"
        className="npcink-v3-change-table"
        columns={columns}
        dataSource={eventsQuery.isError ? [] : events}
        loading={eventsQuery.isLoading || eventsQuery.isFetching}
        scroll={events.length ? { x: 980 } : undefined}
        pagination={eventsQuery.isError || !pagination?.totalItems ? false : {
          current: page,
          pageSize,
          total: pagination?.totalItems || 0,
          showSizeChanger: true,
          responsive: true,
          showTotal: (total) => `共 ${total} 条变更记录`,
        }}
        onChange={(nextPagination) => {
          setPage(nextPagination.current || 1);
          setPageSize(nextPagination.pageSize || 20);
        }}
        locale={{ emptyText: eventsQuery.isError ? null : <Empty description={eventMode === "all" ? "暂无变更数据" : "当前来源暂无记录，可切换到「全部」"} /> }}
      />
    </div>
  );
};
