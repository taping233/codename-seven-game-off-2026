// 保留原门面顺序。内联导入由 Vite 处理嵌套、资源 URL 与压缩。
// 样式与此模块一同就绪，避免失败的 CSS preload 缓存使重试遗漏样式。
import controls from '../../css/base-controls-v4.css?inline';
import rewardFeedback from '../../css/base-reward-feedback.css?inline';
import collection from '../../css/base-collection-v4.css?inline';
import courtyard from '../../css/base-courtyard-v3.css?inline';
import cohesion from '../../css/base-cohesion-v5.css?inline';
import roomTokens from '../../css/base-glass-tokens.css?inline';
import rooms from '../../css/base-rooms-v7.css?inline';
import personnel from '../../css/base-personnel-v12.css?inline';
import logisticsTrade from '../../css/base-logistics-trade-v12.css?inline';
import archiveFacilities from '../../css/base-archive-facilities-v12.css?inline';
import pageMotion from '../../css/base-page-motion-v7.css?inline';
import archive from '../../css/base-archive-v3.css?inline';
import folio from '../../css/base-folio.css?inline';
import roadArt from '../../css/base-road-art.css?inline';
import folioLogistics from '../../css/base-folio-logistics.css?inline';
import folioPeople from '../../css/base-folio-people.css?inline';

const style = document.createElement('style');
style.dataset.baseHubStyles = '1';
style.textContent = [
  controls,
  rewardFeedback,
  collection,
  courtyard,
  cohesion,
  roomTokens,
  rooms,
  personnel,
  logisticsTrade,
  archiveFacilities,
  pageMotion,
  archive,
  folio,
  roadArt,
  folioLogistics,
  folioPeople,
].join('\n');
document.head.appendChild(style);
