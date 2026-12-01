import type { CardPlayUid } from '../battle.play-submission.types.js';
/** Fields attached by battle presenters to their generated HTML containers. */
export interface BattleElement extends HTMLElement {
 _battleToken?: number; _misTimer?: ReturnType<typeof setTimeout>;
 _battleRenderCurrent?: () => boolean;
 _decisionTitle?: string; _choiceKey?: string; _sourceUid?: CardPlayUid; _formationPoolKey?: string;
 _secondaryReturnFocus?: HTMLElement; _selectionHTML?: string;
 _battleHtml?: string; _battleTemplate?: BattleElement;
}
