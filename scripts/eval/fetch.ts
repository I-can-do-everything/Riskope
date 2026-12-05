/** Fill the evaluation price cache: npm run eval:data (add --force to refresh). */
import { fillCache } from './data';

const { fetched, failed } = await fillCache(process.argv.includes('--force'));
console.log(`Fetched ${fetched.length} series${fetched.length ? `: ${fetched.join(', ')}` : ''}.`);
if (failed.length) {
  console.error(`Could not fetch ${failed.length}:\n  ${failed.join('\n  ')}`);
  process.exitCode = 1;
}
