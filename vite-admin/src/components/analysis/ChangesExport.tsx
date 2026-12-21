import { useState } from "react";
import { Button, Space, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";
import type { Asset } from "@/type/v3";
import { fetchComparisonObservations } from "@/services/analysis";
import { changeLabels, describeChange } from "@/pages/shared/hardwareChanges";
import { csvCell, downloadCsvFile } from "@/pages/shared/tabular";
import { formatDateInput } from "@/pages/shared/presentation";

export const ChangesExport = ({ assets, disabled }: { assets: Asset[]; disabled: boolean }) => {
  const [field, setField] = useState("");
  const [notice, setNotice] = useState("");
  const query = useQuery(["v3-analysis-observations", "export"], ({ signal }) => fetchComparisonObservations(signal), {
    enabled: false, retry: false, cacheTime: 0,
  });
  const save = async () => {
    setNotice("");
    const result = await query.refetch();
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    const data = result.data;
    if (!result.isSuccess || !data || data.length !== byId.size || data.some(row => !byId.has(row.assetId))) {
      setNotice("历史采集加载失败或资产范围已变化，请刷新后重试。未导出文件。");
      return;
    }
    const rows = data.flatMap(row => {
      const asset = byId.get(row.assetId)!;
      return row.changes.filter(change => !field || change.field === field).map(change => {
        const diff = describeChange(change);
        return [asset.assetNumber, asset.name, asset.department, diff.field, diff.before, diff.after, row.observations[0].observedAt];
      });
    }).sort((a, b) => b[6].localeCompare(a[6]) || a[0].localeCompare(b[0], "zh-CN"));
    const header = ["资产编号", "资产名称", "部门", "变化字段", "变化前", "变化后", "采集时间"];
    downloadCsvFile(`设备分析-changes-${formatDateInput(new Date().toISOString())}.csv`, [header, ...rows].map(row => row.map(csvCell).join(",")).join("\n"));
    setNotice(`${assets.length} 台中 ${data.filter(row => row.compared.length).length} 台有可比字段，已导出 ${rows.length} 项变化。`);
  };
  return (
    <div className="npcink-v3-analysis-panel is-wide">
      <Space wrap>
        <Typography.Text>硬件变化 · 最近两次采集</Typography.Text>
        <select aria-label="变化类型" disabled={query.isFetching} value={field} onChange={event => { setField(event.target.value); setNotice(""); }}>
          <option value="">全部字段</option>
          {Object.entries(changeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <Button disabled={disabled} loading={query.isFetching} onClick={save}>导出硬件变化</Button>
        <span role="status">{notice}</span>
      </Space>
    </div>
  );
};
