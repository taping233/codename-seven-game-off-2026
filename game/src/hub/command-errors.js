import { gameLanguage, uiText } from '../ui/game-language.js';

// Shared command errors do not load the retired furniture scene or its commands.
export function homeErrorMessage(result) {
  if (!result || result.ok) return '';
  if (gameLanguage() !== 'en' && result.message) return result.message;
  return {
    STALE_REVISION: uiText('基地资料已变化，请刷新后重试。', 'Base data changed. Refresh and try again.'),
    SAVE_FAILED: uiText('保存失败，原布局仍然保留。', 'Could not save. Your previous changes are intact.'),
    INSUFFICIENT_FUNDS: uiText('储备币不足。', 'Not enough Reserve Coins.'),
    PLACEMENT_OVERLAP: uiText('家具位置重叠。', 'Furniture placements overlap.'),
    PLACEMENT_OUT_OF_BOUNDS: uiText('家具超出房间范围。', 'Furniture is outside the room.'),
  }[result.code] || uiText('操作失败，请重试。', 'Could not complete the action. Try again.');
}
