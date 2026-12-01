import { FRAME_LIMITS, getPerformanceSettings, onPerformanceSettingsChange } from './performance-settings.js';
import { sdtDefine } from './sdt-facade.js';
const MAX_FRAME_INTERVAL = 1000 / FRAME_LIMITS.at(-1);

class RenderScheduler {
  // 静态画面零绘制；有限时长动画也遵循预算，输入/状态失效立即补画。
  constructor({ activeFps = 120 } = {}) {
    this.activeInterval = 1000 / activeFps;
    this.lastDraw = -Infinity;
    this.nextDraw = -Infinity;
    this.interval = null;
    this.dirty = true;
    this.animationDirty = false;
    this.environmentDirty = false;
    this.wasActive = null;
    this.wake = null;
  }

  setWake(callback) {
    this.wake = typeof callback === 'function' ? callback : null;
  }

  invalidate(wake = true) {
    this.dirty = true;
    if (wake) this.wake?.();
  }

  invalidateAnimation() {
    this.animationDirty = true;
    this.wake?.();
  }

  invalidateEnvironment() {
    this.environmentDirty = true;
  }

  shouldDraw(now, { covered = false, active = false, ambient = false, ambientFps = 18 } = {}) {
    if (covered) return false;
    const activityChanged = this.wasActive !== active;
    const interval = ambient && !active ? Math.max(this.activeInterval, 1000 / ambientFps) : this.activeInterval;
    // 空闲地图是静态画面：首次进入、活动结束的收尾帧、或输入/状态显式失效时才画。
    // 主循环仍负责逻辑计时，但不再无意义地提交 60 次整图 Canvas 绘制。
    const staticFrame = !active && !this.animationDirty && !this.environmentDirty;
    if (staticFrame && !this.dirty && !activityChanged) return false;
    const immediate = this.dirty || (activityChanged && (active || staticFrame));
    const capped = this.activeInterval === MAX_FRAME_INTERVAL;
    const drawInterval = immediate && capped ? this.activeInterval : interval;
    if (!Number.isFinite(this.nextDraw) || (immediate && !capped)) {
      this.nextDraw = now + drawInterval;
    } else {
      if (drawInterval !== this.interval) {
        this.nextDraw = this.lastDraw + drawInterval;
        this.interval = drawInterval;
      }
      const displayTime = now + 0.5;
      if (displayTime < this.nextDraw) return false;
      // 按理想节拍推进，避免高刷新率屏幕上晚到的帧累积漂移。
      const elapsedDeadlines = Math.floor((displayTime - this.nextDraw) / drawInterval) + 1;
      this.nextDraw += elapsedDeadlines * drawInterval;
    }
    this.interval = drawInterval;
    this.wasActive = active;
    this.lastDraw = now;
    this.dirty = false;
    this.animationDirty = false;
    this.environmentDirty = false;
    return true;
  }
}

// Only draw submission is capped; simulation and input handling keep their own timing.
const renderScheduler = new RenderScheduler({ activeFps: getPerformanceSettings().fps });
onPerformanceSettingsChange(({ fps }) => {
  renderScheduler.activeInterval = 1000 / fps;
  renderScheduler.invalidate();
});
sdtDefine('RenderScheduler', renderScheduler);

export { RenderScheduler, renderScheduler };
