/** Entry point of the opt-in live check (npm run ai:live). The logic is in aiLiveCheck.ts, which the unit test imports. */
import { runLiveCheck } from './aiLiveCheck';

void runLiveCheck({ env: process.env }).then((code) => process.exit(code));
