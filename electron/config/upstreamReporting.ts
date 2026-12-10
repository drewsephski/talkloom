/**
 * Whether this build reports to the original Natively project's servers.
 *
 * Talkloom is a fork. Natively's own builds count installs, send product usage
 * events (with the install id and the hardware id), mirror own-key AI usage and
 * collect reviews. None of that belongs to this project's users, so it is off.
 *
 * The senders stay in the code so upstream changes still merge and their tests
 * still run. `NATIVELY_REPORT_UPSTREAM=1` turns them on for those tests; a
 * packaged app started from the Dock or Start menu inherits no environment, so
 * it cannot be switched on by accident.
 */
export function reportsToUpstream(env: NodeJS.ProcessEnv = process.env): boolean {
    return env.NATIVELY_REPORT_UPSTREAM === '1';
}
