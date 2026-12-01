import { createRequestedDomain } from './requested-card-runtime.domain.js';
import { createDefaultBattleContext } from '../core/battle.default-context.js';

// The browser compatibility path binds the one default battle at each call.
/** @type {ReturnType<typeof createRequestedDomain>['requestedBattleState']} */
export const requestedBattleState = (...args) => createRequestedDomain(createDefaultBattleContext()).requestedBattleState(...args);
