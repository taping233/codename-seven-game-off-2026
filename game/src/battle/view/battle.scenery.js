// 当前将一张完整画幅作为战斗底景，站位由战斗舞台维护。
const floodgate = Object.freeze({ key:'planar-floodgate',
  image:new URL('../../../assets/scenes/battle/winter-astrolabe-nai5.webp',import.meta.url).href,
  stageLayers:true });

const storybook = Object.freeze({
  key: 'storybook',
  image: new URL('../../../assets/scenes/battle-storybook/glass-bubble-ripples.webp', import.meta.url).href,
  stageLayers: true,
});

export function selectBattleScenery({layerIdx=0,isBoss=false,presentation=''}={}) {
  void layerIdx; void isBoss;
  return presentation === 'storybook' ? storybook : floodgate;
}

// 只在本场首次挂载时捕获层号；面板返回、重绘或旧解码回调不读取实时地图层。
export function createBattleSceneryCapture(presentation = '') {
  let token=null, selected=null;
  return (snapshot, fallbackLayer=0) => {
    if (token !== snapshot.battleToken || !selected) {
      token=snapshot.battleToken;
      selected=selectBattleScenery({layerIdx:Number.isInteger(snapshot.opts?.layerIdx) ? snapshot.opts.layerIdx : fallbackLayer,isBoss:!!snapshot.opts?.isBoss,presentation});
    }
    return selected;
  };
}
