import { BackupManagementPanels, BackupRestoreModal } from "@/components/backup-management";
import { invalidateAssetViews } from "@/pages/shared/cache";
import { HelpLabel } from "@/components/HelpLabel";
import { cleanupObservations, getSettings, updateSettings } from "@/services/v3";
import type { InventorySettings } from "@/type/v3";
import { RestUrl } from "@/utils/index";
import { PlusOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, InputNumber, Modal, Select, Switch, Typography, message } from "antd";
import { useEffect, useState } from "react";
import { TokenModal } from "@/pages/settings/TokenModal";
import { AssistantTokenModal } from "@/pages/settings/AssistantTokenModal";
import {
  departmentSelectOptions,
  departmentTagRender,
  normalizeDepartmentList,
} from "@/pages/shared/departments";

const { Text, Title } = Typography;

export const SettingsWorkspace = () => {
  const [form] = Form.useForm<InventorySettings>();
  const selectedDepartments = Form.useWatch("departments", form);
  const deleteOnUninstall = Form.useWatch("deleteDataOnUninstall", form);
  const [backupImportModalOpen, setBackupImportModalOpen] = useState(false);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [assistantTokenModalOpen, setAssistantTokenModalOpen] = useState(false);
  const [newDepartment, setNewDepartment] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(["v3-settings"], getSettings);
  const settingsMutation = useMutation(updateSettings, {
    onSuccess: (settings) => {
      queryClient.setQueryData(["v3-settings"], settings);
      setHasUnsavedChanges(false);
      message.success("设置已保存");
    },
  });
  const cleanupMutation = useMutation(cleanupObservations, {
    onSuccess: (result) => {
      queryClient.invalidateQueries(["v3-observations"]);
      queryClient.invalidateQueries(["v3-asset-observations"]);
      queryClient.invalidateQueries(["v3-analysis-observations"]);
      message.success(result.deleted ? `已清理 ${result.deleted} 条过期采集快照` : "没有需要清理的过期快照");
    },
  });

  const addDepartment = () => {
    const department = newDepartment.trim().slice(0, 80);
    if (!department) {
      message.warning("请输入部门名称");
      return;
    }
    const departments = normalizeDepartmentList(form.getFieldValue("departments") || []);
    if (departments.includes(department)) {
      message.info("该部门已经存在");
      setNewDepartment("");
      return;
    }
    form.setFieldValue("departments", normalizeDepartmentList([...departments, department]));
    setHasUnsavedChanges(true);
    setNewDepartment("");
  };

  useEffect(() => {
    if (settingsQuery.data && !hasUnsavedChanges) {
      form.setFieldsValue({
        ...settingsQuery.data,
        departments: normalizeDepartmentList(settingsQuery.data.departments),
      });
    }
  }, [form, hasUnsavedChanges, settingsQuery.data]);

  return (
    <div className="npcink-v3-section">
      <div className="npcink-v3-section-header">
        <div>
          <Title level={3}>设置</Title>
          <Text type="secondary">管理设备上传、AI 访问、部门与数据保留。</Text>
        </div>
      </div>
      {settingsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="设置加载失败"
          description="为避免覆盖现有配置，加载成功前不能保存设置或管理令牌。"
          action={<Button onClick={() => settingsQuery.refetch()}>重试</Button>}
        />
      ) : null}
      <div className="npcink-v3-settings-panel">
        <Form
          form={form}
          disabled={settingsQuery.isError || settingsQuery.isLoading || settingsMutation.isLoading}
          className="npcink-v3-global-settings-form"
          layout="vertical"
          onValuesChange={() => setHasUnsavedChanges(true)}
          onFinish={(values) => {
            if (!settingsQuery.data || settingsQuery.isError || settingsMutation.isLoading) return;
            settingsMutation.mutate({
              ...values,
              departments: normalizeDepartmentList(values.departments),
            });
          }}
        >
          <div className="npcink-v3-settings-section">
            <div className="npcink-v3-settings-section-head">
              <Title level={4}>设备接入</Title>
              <Button disabled={!settingsQuery.isSuccess} onClick={() => setTokenModalOpen(true)}>管理上传令牌</Button>
            </div>
            <div className="npcink-v3-settings-grid">
              <Form.Item
                name="clientUploadBaseUrl"
                label={<HelpLabel label="外部访问地址" description="留空使用当前站点 REST 地址；反向代理、内网穿透或 HTTPS 域名不一致时再填写。" />}
                className="npcink-v3-settings-wide"
              >
                <Input placeholder={RestUrl} />
              </Form.Item>
            </div>
          </div>
          <div className="npcink-v3-settings-section">
            <div className="npcink-v3-settings-section-head">
              <Title level={4}>AI 数据访问</Title>
              <Button disabled={!settingsQuery.isSuccess} onClick={() => setAssistantTokenModalOpen(true)}>管理 AI 只读令牌</Button>
            </div>
            <Text type="secondary">授权本地 AI 查询本站资产、硬件、身份复核和登记金额。此令牌不能用于设备上传。</Text>
          </div>
          <div className="npcink-v3-settings-section">
            <Title level={4}>采集快照保留</Title>
            <div className="npcink-v3-settings-grid">
              <Form.Item name="observationRetentionDays" label={<HelpLabel label="保留天数（天）" description="清理时始终保留每台资产的最新快照。" />} extra="0 天不清理；设为大于 0 的天数并保存后，每日清理过期历史快照。">
                <InputNumber min={0} max={3650} precision={0} />
              </Form.Item>
            </div>
            <Button
              loading={cleanupMutation.isLoading}
              disabled={settingsQuery.isError || settingsQuery.isLoading || Number(settingsQuery.data?.observationRetentionDays || 0) <= 0}
              onClick={() => Modal.confirm({
                title: "立即清理过期采集快照？",
                content: "将按当前已保存的保留天数删除历史快照，并保留每台资产的最新快照。此操作不可撤销。",
                okText: "确认清理",
                okButtonProps: { danger: true },
                cancelText: "取消",
                onOk: () => cleanupMutation.mutateAsync(),
              })}
            >立即清理</Button>
          </div>
          <div className="npcink-v3-settings-section">
            <Title level={4}>部门管理</Title>
            <div className="npcink-v3-settings-grid">
              <Form.Item
                name="departments"
                label={<HelpLabel label="部门列表" description="未分配是系统兜底部门，不能删除；设备详情、批量修改和表格导入只能选择这里维护的部门。" />}
                className="npcink-v3-settings-wide"
              >
                <Select
                  mode="multiple"
                  showSearch
                  options={departmentSelectOptions(selectedDepartments || [])}
                  tagRender={departmentTagRender}
                  onChange={(value) => form.setFieldValue("departments", normalizeDepartmentList(value))}
                  placeholder="已维护的部门"
                  popupMatchSelectWidth={false}
                />
              </Form.Item>
              <div className="npcink-v3-settings-wide npcink-v3-department-add-row">
                <Input
                  value={newDepartment}
                  maxLength={80}
                  placeholder="输入新部门名称，例如：财务部"
                  onChange={(event) => setNewDepartment(event.target.value)}
                  onPressEnter={(event) => {
                    event.preventDefault();
                    addDepartment();
                  }}
                />
                <Button type="primary" icon={<PlusOutlined />} onClick={addDepartment}>
                  添加部门
                </Button>
              </div>
            </div>
          </div>
          <details className="npcink-v3-settings-section npcink-v3-danger-section">
            <summary>危险操作 · 卸载数据策略{deleteOnUninstall ? "（已选择删除）" : ""}</summary>
            <div className="npcink-v3-settings-grid">
              <div className="npcink-v3-setting-switch-row">
                <div>
                  <Text strong>卸载时删除数据</Text>
                  <Text type="secondary">开启后，删除插件时会清理插件数据表和设置。</Text>
                </div>
                <Form.Item name="deleteDataOnUninstall" valuePropName="checked" noStyle>
                  <Switch checkedChildren="删除" unCheckedChildren="保留" />
                </Form.Item>
              </div>
            </div>
          </details>
          <div className="npcink-v3-settings-actions">
            {hasUnsavedChanges ? <Text type="warning">有未保存的更改</Text> : null}
            <Button type="primary" htmlType="submit" disabled={settingsQuery.isError || settingsQuery.isLoading} loading={settingsMutation.isLoading}>
              保存设置
            </Button>
          </div>
        </Form>
      </div>
      <div className="npcink-v3-data-tools">
        <Title level={4}>备份与恢复</Title>
        <BackupManagementPanels onOpenImport={() => {
          if (hasUnsavedChanges) return message.warning("请先保存设置，或刷新页面放弃修改后再恢复备份");
          setBackupImportModalOpen(true);
        }} />
      </div>
      <BackupRestoreModal
        open={backupImportModalOpen}
        onClose={() => setBackupImportModalOpen(false)}
        onImported={() => {
          invalidateAssetViews(queryClient);
          queryClient.invalidateQueries(["v3-asset-identities"]);
          queryClient.invalidateQueries(["v3-asset-observations"]);
          queryClient.invalidateQueries(["v3-observations"]);
          queryClient.invalidateQueries(["v3-settings"]);
        }}
      />
      <TokenModal open={tokenModalOpen} onClose={() => setTokenModalOpen(false)} />
      <AssistantTokenModal open={assistantTokenModalOpen} onClose={() => setAssistantTokenModalOpen(false)} />
    </div>
  );
};
