import { createAssistantToken, getAssistantTokens, revokeAssistantToken } from "@/services/v3";
import type { AssistantToken, CreatedAssistantToken } from "@/type/v3";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, Modal, Popconfirm, Space, Table, Tag, Typography, message } from "antd";
import { useState } from "react";
import type { ColumnsType } from "antd/es/table";

export const AssistantTokenModal = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [form] = Form.useForm<{ name: string }>();
  const [created, setCreated] = useState<CreatedAssistantToken | null>(null);
  const client = useQueryClient();
  const key = ["assistant-tokens"];
  const tokens = useQuery(key, getAssistantTokens, { enabled: open, staleTime: 0 });
  const create = useMutation(createAssistantToken, {
    cacheTime: 0,
    onSuccess: (token) => {
      setCreated(token);
      form.resetFields();
      client.invalidateQueries(key);
    },
  });
  const revoke = useMutation(revokeAssistantToken, {
    onSuccess: (_, id) => {
      if (created?.id === id) setCreated(null);
      client.invalidateQueries(key);
      message.success("AI 只读令牌已停用");
    },
  });
  const busy = create.isLoading || revoke.isLoading;
  const columns: ColumnsType<AssistantToken> = [
    { title: "名称", dataIndex: "name" }, { title: "编号", dataIndex: "id" },
    { title: "状态", dataIndex: "enabled", render: (enabled: boolean) => <Tag color={enabled ? "green" : "default"}>{enabled ? "启用" : "停用"}</Tag> },
    { title: "创建时间", dataIndex: "createdAt" },
    { title: "操作", render: (_, token) => (
      <Popconfirm title="停用后，使用此令牌的 AI 将无法查询。确认停用？" onConfirm={() => revoke.mutate(token.id)}>
        <Button danger size="small" disabled={!token.enabled || busy}>停用</Button>
      </Popconfirm>
    ) },
  ];
  return <Modal title="本地 AI 只读令牌" open={open} onCancel={() => {
    if (busy) return;
    setCreated(null);
    create.reset();
    revoke.reset();
    onClose();
  }} footer={null} width={760} destroyOnHidden>
    <Space direction="vertical" style={{ width: "100%" }} size="middle">
      <Typography.Text>持有者可查询本站资产资料、硬件、采集与身份复核信息，以及采购价、二手市场价和登记净值。不能上传、修改或删除资产。仅授权给可信设备。</Typography.Text>
      {created && <Alert type="warning" showIcon message="只显示一次，请立即保存到本机安全凭据存储" description={<Input.Password readOnly value={created.token} onFocus={e => e.currentTarget.select()} />} />}
      {(create.isError || revoke.isError) && <Alert type="error" message="未确认操作成功，请刷新令牌列表核对后再操作。" action={<Button onClick={() => tokens.refetch()}>刷新</Button>} />}
      <Form className="npcink-v3-ai-token-form" form={form} preserve={false} layout="inline" onFinish={v => create.mutate(v.name || "Local AI")}>
        <Form.Item name="name"><Input placeholder="例如：本机 AI" maxLength={80} /></Form.Item>
        <Button type="primary" htmlType="submit" disabled={busy || !!created || !tokens.isSuccess} loading={create.isLoading}>创建只读令牌</Button>
      </Form>
      {tokens.isError ? <Alert type="error" message="令牌列表读取失败" action={<Button onClick={() => tokens.refetch()}>重试</Button>} /> :
        <Table rowKey="id" size="small" loading={tokens.isFetching} dataSource={tokens.data} columns={columns} pagination={false} />}
    </Space>
  </Modal>;
};
