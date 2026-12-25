import { createAssistantToken, getAssistantTokens, revokeAssistantToken } from "@/services/v3";
import type { AssistantToken, CreatedAssistantToken } from "@/type/v3";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, Modal, Space, Table, Tag, Typography, message } from "antd";
import { useEffect, useState } from "react";
import type { ColumnsType } from "antd/es/table";
const { Text } = Typography;
export const AssistantTokenModal = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
 const [form]=Form.useForm<{name:string}>(); const [created,setCreated]=useState<CreatedAssistantToken|null>(null); const qc=useQueryClient(); const q=useQuery(["assistant-tokens"],getAssistantTokens,{enabled:open});
 const create=useMutation(createAssistantToken,{onSuccess:t=>{setCreated(t);form.resetFields();qc.invalidateQueries(["assistant-tokens"]);message.success("AI 只读令牌已创建，请立即保存");}});
 const revoke=useMutation(revokeAssistantToken,{onSuccess:()=>{qc.invalidateQueries(["assistant-tokens"]);message.success("AI 只读令牌已停用");}});
 useEffect(()=>{if(!open)setCreated(null)},[open]);
 const cols:ColumnsType<AssistantToken>=[{title:"名称",dataIndex:"name"},{title:"编号",dataIndex:"id"},{title:"状态",dataIndex:"enabled",render:(v:boolean)=><Tag color={v?"green":"default"}>{v?"启用":"停用"}</Tag>},{title:"创建时间",dataIndex:"createdAt"},{title:"操作",render:(_,t)=><Button danger size="small" disabled={!t.enabled} onClick={()=>revoke.mutate(t.id)}>停用</Button>}];
 return <Modal title="本地 AI 只读令牌" open={open} onCancel={onClose} footer={null} width={760} destroyOnHidden>
  <Space direction="vertical" style={{width:"100%"}} size="middle"><Text type="secondary">仅供本地 npcink-inventory CLI 查询设备事实，不能上传、修改、合并或删除资产。</Text>
  {created?<Alert type="warning" showIcon message="只显示一次，请立即复制到本机安全凭据存储" description={<Input.Password readOnly value={created.token} onFocus={e=>e.currentTarget.select()} />}/>:null}
  <Form form={form} layout="inline" onFinish={v=>create.mutate(v.name||"Local AI")}><Form.Item name="name"><Input placeholder="例如：本机 AI" maxLength={80}/></Form.Item><Button type="primary" htmlType="submit" loading={create.isLoading}>创建只读令牌</Button></Form>
  <Table rowKey="id" size="small" loading={q.isLoading} dataSource={q.data||[]} columns={cols} pagination={false}/></Space>
 </Modal>;
};
