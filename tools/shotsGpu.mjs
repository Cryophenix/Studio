import { PROJECT } from '../config.mjs';
import { askService, ensureService } from './browser.mjs';
import { chromePlan, drawnInSoftware, machine, planLines } from './chrome.mjs';
import { flag, readCommand } from './cli.mjs';

const GPU = {
  name: 'shots gpu',
  usage: `usage: studio shots gpu [--gpu] [--dry-run]
  asks the shot service's Chrome which graphics card and renderer it reports, so software and hardware drawing can be told apart`,
  flags: [
    flag('--gpu', 'the Chrome that draws on the graphics card (default shots.gpu in studio.config.mjs)'),
    flag('--dry-run', 'prints how Chrome would be started and asks nothing'),
  ],
};

const options = readCommand(GPU);
const browser = { gpu: options.gpu ?? Boolean(PROJECT.config.shots.gpu), headed: false, unpaced: false };
const plan = chromePlan({ ...browser, shots: PROJECT.config.shots });
console.log(`machine: ${machine()}`);
console.log(planLines(plan).join('\n'));
if (!options.dryRun) {
  try {
    await ensureService();
    const said = await askService('/gpu', { root: PROJECT.root, browser }, 120000);
    if (said.errors?.length) throw new Error(said.errors.join(' | '));
    console.log(`renderer: ${said.renderer}\nvendor: ${said.vendor}\ntimer query: ${said.timer ? 'yes, the graphics card can time its own work' : 'no'}`);
    console.log(drawnInSoftware(said.renderer) ? 'drawn in SOFTWARE: frame times mean nothing here, counts hold' : 'drawn by the graphics card');
  } catch (error) {
    console.error(`shots gpu: ${error.message}`);
    process.exitCode = 1;
  }
}
