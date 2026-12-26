import type { Asset } from "@/type/v3";
import { assetHardwareContext } from "@/utils/hardwareFacts";
import { Checkbox, Tag } from "antd";
import { cardBaseboardLabel, cardCpuLabel, cardGraphicsLabel, customAssetInfo } from "@/pages/shared/assets";
import { assetUpdateDateText, isComputerAsset } from "@/pages/shared/finance";
import {
  PlatformMark,
  computerDeviceType,
  fieldText,
  formatDateOnly,
  formatMemoryDiskText,
  highlightText,
  resolvePlatformVisual,
  statusLabel,
  statusColor,
} from "@/pages/shared/presentation";

export interface AssetCardProps {
  asset: Asset;
  onOpen: () => void;
  searchKeyword?: string;
  selected: boolean;
  onSelect: () => void;
}

export const AssetCard = ({
  asset,
  onOpen,
  searchKeyword = "",
  selected,
  onSelect,
}: AssetCardProps) => {
  const { summary, manualHardware, extracted } = assetHardwareContext(asset);
  const title = asset.name || asset.ownerName || "未命名资产";
  const isPc = isComputerAsset(asset);
  const customInfo = !isPc ? customAssetInfo(asset) : null;
  const baseboardLabel = cardBaseboardLabel(extracted.deviceModel || extracted.baseboard);
  const sameModel = extracted.deviceModel && asset.name?.trim() === extracted.deviceModel.trim();
  const cpuLabel = cardCpuLabel(extracted.cpu);
  const graphicsLabel = cardGraphicsLabel(extracted.graphics, extracted.cpu);
  const platformVisual = resolvePlatformVisual(extracted.platform, extracted.cpu, extracted.deviceModel);

  return (
    <div className={`npcink-v3-asset-card${selected ? " is-selected" : ""}`}>
      <button
        type="button"
        className="npcink-v3-card-open"
        title={customInfo?.title || [title, asset.assetNumber, !sameModel && fieldText(extracted.deviceModel || extracted.baseboard)].filter(Boolean).join(" · ")}
        aria-label={`查看 ${asset.assetNumber || title}`}
        aria-description={isPc ? platformVisual.label : undefined}
        onClick={onOpen}
      />
      <Checkbox className="npcink-v3-card-check" aria-label={`选择 ${asset.assetNumber || title}`} checked={selected} onChange={onSelect} />
      {customInfo ? (
        <div className="npcink-v3-asset-card-body npcink-v3-custom-card-body">
          <h3>{highlightText(customInfo.title, searchKeyword)}</h3>
          <dl>
            <div>
              <dt>编号：</dt>
              <dd className="npcink-v3-card-asset-number">{highlightText(customInfo.number, searchKeyword, true)}</dd>
            </div>
            <div>
              <dt>分类：</dt>
              <dd>{highlightText(customInfo.category, searchKeyword)}</dd>
            </div>
            <div>
              <dt>使用：</dt>
              <dd>{highlightText(customInfo.usage, searchKeyword)}</dd>
            </div>
            <div>
              <dt>价格：</dt>
              <dd>{customInfo.priceText}</dd>
            </div>
            <div>
              <dt>状态：</dt>
              <dd>{customInfo.status || "-"}</dd>
            </div>
            <div>
              <dt>购置：</dt>
              <dd>{customInfo.orderTime ? formatDateOnly(customInfo.orderTime) : "未登记"}</dd>
            </div>
            <div>
              <dt>更新：</dt>
              <dd>{assetUpdateDateText(asset)}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <>
          <div className="npcink-v3-card-heading">
            <PlatformMark visual={platformVisual} variant="card" />
            <div>
              <h3>{highlightText(title, searchKeyword)}</h3>
              <span>{highlightText(asset.assetNumber, searchKeyword, true)}</span>
            </div>
          </div>
          <div className="npcink-v3-card-owner">
            {asset.name && asset.ownerName && <span>{highlightText(asset.ownerName, searchKeyword)}</span>}
            <span>{highlightText(asset.department, searchKeyword)}</span>
            <span>{computerDeviceType(asset.category)}</span>
          </div>
          <dl className="npcink-v3-card-specs">
            {!sameModel && (
              <><dt>{extracted.deviceModel ? "型号" : "主板"}</dt><dd>{highlightText(baseboardLabel, searchKeyword)}</dd></>
            )}
            <dt>处理器</dt><dd>{highlightText(cpuLabel, searchKeyword)}</dd>
            <dt>内存 / 硬盘</dt><dd className="npcink-v3-capacity">{formatMemoryDiskText(summary, manualHardware)}</dd>
            <dt>显卡</dt><dd>{highlightText(graphicsLabel, searchKeyword)}</dd>
          </dl>
          <div className="npcink-v3-card-foot">
            <Tag bordered={false} color={statusColor[asset.status]}>{statusLabel(asset.status)}</Tag>
            <span>采集 {assetUpdateDateText(asset)}</span>
          </div>
        </>
      )}
    </div>
  );
};
