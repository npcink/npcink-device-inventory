import { HelpLabel } from "@/components/HelpLabel";
import { getSettings, importAssets, lookupImportAssets } from "@/services/v3";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Grid,
  Input,
  Modal,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import { useMemo, useState } from "react";
import type { JsonRecord } from "@/type/v3";
import { normalizeDepartmentList } from "@/pages/shared/departments";
import {
  AssetImportPreviewRow,
  AssetImportSection,
  AssetImportStrategy,
  DEFAULT_ASSET_IMPORT_SECTIONS,
} from "@/pages/shared/options";
import { fieldText, statusLabel } from "@/pages/shared/presentation";
import {
  buildImportPreviewRows,
  downloadCsvFile,
  importFieldValue,
  importTemplateCsv,
  parseTabularText,
} from "@/pages/shared/tabular";

const { Text } = Typography;

const assetPreviewFields = [
  { title: "编号", width: "13%", value: (row: AssetImportPreviewRow) => fieldText(row.input.assetNumber) },
  { title: "名称", value: (row: AssetImportPreviewRow) => fieldText(row.input.name) },
  { title: "使用人", width: "9%", value: (row: AssetImportPreviewRow) => fieldText(row.input.ownerName) },
  { title: "部门", width: "11%", value: (row: AssetImportPreviewRow) => fieldText(row.input.department) },
  { title: "状态", width: 64, value: (row: AssetImportPreviewRow) => statusLabel(String(row.input.status || "")) },
];

const previewActions = {
  create: { label: "新增", color: "green" },
  update: { label: "更新", color: "blue" },
  invalid: { label: "错误", color: "red" },
  skip: { label: "跳过", color: "default" },
};

const renderPreviewAction = (action: AssetImportPreviewRow["action"]) => (
  <Tag color={previewActions[action].color}>{previewActions[action].label}</Tag>
);

const renderPreviewErrors = (row: AssetImportPreviewRow) => row.errors.length ? (
  <ul className="npcink-v3-import-errors">
    {row.errors.map((error) => <li key={error}><Text type="danger">{error}</Text></li>)}
  </ul>
) : null;

export interface AssetImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (result: { created: number; updated: number }) => void;
}

export const AssetImportModal = ({ open, onClose, onImported }: AssetImportModalProps) => {
  const [rawText, setRawText] = useState("");
  const [strategy, setStrategy] = useState<AssetImportStrategy>("upsert-by-number");
  const [sections, setSections] = useState<AssetImportSection[]>(DEFAULT_ASSET_IMPORT_SECTIONS);
  const [sourceRows, setSourceRows] = useState<JsonRecord[] | null>(null);
  const { md: widePreview } = Grid.useBreakpoint();
  const settingsQuery = useQuery(["v3-settings"], getSettings, { enabled: open, staleTime: 60_000 });
  const departmentOptions = useMemo(
    () => normalizeDepartmentList(settingsQuery.data?.departments || []),
    [settingsQuery.data?.departments]
  );
  const numbers = useMemo(() => Array.from(new Set(
    (sourceRows || []).map((row) => importFieldValue(row, "assetNumber").trim())
      .filter((number) => number && Array.from(number).length <= 64)
  )).sort(), [sourceRows]);
  const existingAssetsQuery = useQuery(
    ["v3-assets-import-index", numbers],
    ({ signal }) => lookupImportAssets(numbers, signal),
    { enabled: open && numbers.length > 0, cacheTime: 0 },
  );
  const preflightReady = Boolean(
    settingsQuery.data &&
    !settingsQuery.isError && !settingsQuery.isFetching &&
    (!numbers.length || (existingAssetsQuery.data && !existingAssetsQuery.isError && !existingAssetsQuery.isFetching))
  );
  const previewRows = useMemo(
    () => sourceRows && preflightReady
      ? buildImportPreviewRows(sourceRows, existingAssetsQuery.data || [], strategy, sections, departmentOptions)
      : [],
    [sourceRows, preflightReady, existingAssetsQuery.data, strategy, sections, departmentOptions]
  );
  const executableCount = previewRows.filter((row) => row.action === "create" || row.action === "update").length;
  const importMutation = useMutation(
    async (rows: AssetImportPreviewRow[]) => {
      const executable = rows.filter((row) => row.action === "create" || row.action === "update");
      const result = await importAssets(executable.map((row) => ({
        operation: row.action as "create" | "update",
        uuid: row.existing?.uuid,
        input: row.input,
      })));
      return { ...result, skipped: rows.filter((row) => row.action === "skip").length, invalid: rows.filter((row) => row.action === "invalid").length };
    },
    {
      onSuccess: (result) => {
        onImported(result);
        message.success(`导入完成：新增 ${result.created} 条，更新 ${result.updated} 条，跳过 ${result.skipped} 条${result.invalid ? `，${result.invalid} 条错误行未提交` : ""}`);
        setRawText("");
        setSourceRows(null);
        onClose();
      },
    }
  );

  const parseSource = (text = rawText) => {
    setSourceRows(null);
    try {
      const rows = parseTabularText(text);
      setSourceRows(rows);
      if (!rows.length) {
        message.warning("没有识别到可导入的数据");
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : "解析失败");
    }
  };

  return (
    <Modal
      title="资产表格导入"
      open={open}
      onCancel={onClose}
      width={980}
      className="npcink-v3-import-modal"
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="preview" disabled={existingAssetsQuery.isFetching || importMutation.isLoading} onClick={() => parseSource()}>
          生成预览
        </Button>,
        <Button
          key="import"
          type="primary"
          disabled={
            !preflightReady ||
            executableCount < 1 || executableCount > 100
          }
          loading={importMutation.isLoading}
          onClick={() => importMutation.mutate(previewRows)}
        >
          导入可执行数据
        </Button>,
      ]}
    >
      <Space direction="vertical" size={12} className="npcink-v3-detail-stack">
        <Alert
          type="info"
          showIcon
          message="只支持标准资产 CSV"
          description="请先下载模板填写。导入以资产编号为匹配键，可选择仅新增、仅更新，或按编号新增/更新。"
        />
        {settingsQuery.isError || existingAssetsQuery.isError ? (
          <Alert
            type="error"
            showIcon
            message="导入预检数据加载失败"
            description="无法安全判断部门和已有资产，请重试后再导入。"
            action={<Button onClick={() => {
              if (settingsQuery.isError) void settingsQuery.refetch();
              if (numbers.length && existingAssetsQuery.isError) void existingAssetsQuery.refetch();
            }}>重试</Button>}
          />
        ) : null}
        {settingsQuery.isFetching || existingAssetsQuery.isFetching ? (
          <Alert type="info" showIcon message="正在核对导入数据" />
        ) : null}
        {executableCount > 100 ? <Alert type="warning" showIcon message="单次最多导入 100 条可执行数据，请拆分 CSV。" /> : null}
        <Alert type="info" showIcon message="只提交可执行行" description="预检错误行和跳过行不会提交。任一已提交行写入失败，本次提交全部回滚。" />
        <Space wrap>
          <Button onClick={() => downloadCsvFile(`asset-import-template-${Date.now()}.csv`, importTemplateCsv())}>
            下载导入模板
          </Button>
          <Radio.Group
            value={strategy}
            onChange={(event) => setStrategy(event.target.value)}
            options={[
              { label: "新增或更新", value: "upsert-by-number" },
              { label: "只新增", value: "create-only" },
              { label: "只更新", value: "update-by-number" },
            ]}
          />
        </Space>
        <div>
          <Text strong><HelpLabel label="导入数据" description="仅修改勾选分组中已填写的字段；空白单元格保留已有值。金额须为非负数，购置日期使用 YYYY-MM-DD。" /></Text>
          <Checkbox.Group
            className="npcink-v3-checkbox-row"
            value={sections}
            onChange={(values) => setSections(values as AssetImportSection[])}
            options={[
              { label: "基础信息", value: "basic" },
              { label: "财务信息", value: "finance" },
              { label: "手动硬件", value: "hardware" },
            ]}
          />
        </div>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) {
              return;
            }
            setRawText("");
            setSourceRows(null);
            const reader = new FileReader();
            reader.onload = () => {
              const text = String(reader.result || "");
              setRawText(text);
              parseSource(text);
            };
            reader.onerror = () => message.error("文件读取失败，请重新选择 CSV 文件");
            reader.readAsText(file);
          }}
        />
        <Input.TextArea
          rows={6}
          value={rawText}
          onChange={(event) => {
            setRawText(event.target.value);
            setSourceRows(null);
          }}
          placeholder="粘贴标准 CSV。第一行应使用模板表头：资产编号,资产名称,资产类型,使用人,部门,状态..."
        />
        <Table<AssetImportPreviewRow>
          className="npcink-v3-import-preview"
          rowKey="key"
          size="small"
          tableLayout="fixed"
          pagination={previewRows.length > 5 ? { pageSize: 5, showSizeChanger: false } : false}
          dataSource={previewRows}
          columns={[
            { title: "行号", dataIndex: "rowNumber", width: 56 },
            ...(widePreview ? [
              { title: "动作", key: "action", width: 64, render: (_: unknown, row: AssetImportPreviewRow) => renderPreviewAction(row.action) },
              ...assetPreviewFields.map(({ title, width, value }) => ({
                title, key: title, width, render: (_: unknown, row: AssetImportPreviewRow) => value(row),
              })),
              {
                title: "校验",
                key: "validation",
                width: "29%",
                render: (_: unknown, row: AssetImportPreviewRow) => renderPreviewErrors(row) ?? <Text type="secondary">通过</Text>,
              },
            ] : [{
              title: "预检结果",
              key: "result",
              render: (_: unknown, row: AssetImportPreviewRow) => (
                <div>
                  {renderPreviewAction(row.action)}
                  {renderPreviewErrors(row)}
                  <details className="npcink-v3-import-preview-fields">
                    <summary aria-label={`查看资产字段（第 ${row.rowNumber} 行）`}>查看资产字段</summary>
                    <dl>
                      {assetPreviewFields.map(({ title, value }) => (
                        <div key={title}><dt>{title}</dt><dd>{value(row)}</dd></div>
                      ))}
                    </dl>
                  </details>
                </div>
              ),
            }]),
          ]}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="先粘贴或选择文件，再生成导入预览"
              />
            ),
          }}
        />
      </Space>
    </Modal>
  );
};
