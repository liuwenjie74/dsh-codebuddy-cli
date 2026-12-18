# Multi-Account Isolated Environment Guide (China & International)

The account pool gives each China or International account its own CodeBuddy CLI configuration directory and Windows user-directory environment, keeping multiple accounts isolated on the same machine. The model picker lists bare model IDs and routes requests to the account currently selected on that region's settings page; when quota-based rotation is enabled, an exhausted account yields to the next signed-in account in the same region.

> **Region difference**: China supports both the machine default CLI sign-in and isolated environments (and allows switching back to default sign-in), whereas International exposes no default account to avoid cross-region credential bleed—add an isolated environment and sign in there first.

Windows is supported with the official CodeBuddy CLI `2.174.0` and above: the npm `codebuddy.cmd` or the official `codebuddy.exe`. `2.174.0 / 2.177.0 / 2.185.0 / 2.191.3` are verified and newer builds are used with a warning. Native executables rely on honouring the isolated directories -- an account that does not show a local sign-in reports no credential and never borrows another account. Other operating systems and non-official entrypoints (for example an arbitrary `node.exe` running a custom script) cannot use isolated account calls. Default single-account mode remains available.

## Add and sign in

1. Open **Multiple Accounts** on the target region tab and click **Add account** to create a new isolated environment (a default editable label is assigned automatically).
2. Prepare the official sign-in command. It starts a dedicated PowerShell script and contains no login credential.
3. Run the command in a new PowerShell window. Choose the site matching the region in the official CLI menu (**China Site** for China, **International Site** for International), verify the account identity, finish sign-in, and exit the CLI.
4. Return to settings, switch to the environment if needed, and refresh the model catalog.
5. Choose the desired model in the DSH model picker; requests are routed to the isolated account currently selected on the settings page.

Adding or selecting an environment and refreshing its model catalog send no model prompt. Catalog refresh does not run DSH business tools. The first actual conversation is subject to the selected model and the official service's usage rules.

## Routing and failures

The model picker exposes bare model IDs without mandatory environment prefixes, routing requests to the currently selected account in settings. Legacy conversations carrying an older environment-bound model ID are still recognised; if that bound account has been removed from the management list, those old conversations fail explicitly instead of silently falling back to another account or the default sign-in.

The plugin does not rotate accounts by default: a 401, network error, permission failure or timeout is reported as-is, because switching accounts would only repeat the failure and hide the real cause. Only when "switch account when credits run out" is enabled on the settings page, and the upstream explicitly reports a quota error (`CLI_INSUFFICIENT_BALANCE` or HTTP 402) before anything has been streamed, does the plugin mark that account as exhausted (10-minute cooldown) and step aside to the next account in the same region that has a sign-in record. Rerun the generated official sign-in command for the affected environment and choose the matching regional site; if the profile directory was ever signed in on the wrong regional site and hits endpoint mismatch or `401`, also clear the prewarmed cache files (`CodeBuddy-Environment-Cache`, `CodeBuddy-Product-Cache*`, `ab_test_snapshot`) under that `configDir/local_storage/` directory. The CLI gate is a shape check plus a floor: 2.174.0 and above are allowed, with 2.174.0, 2.177.0, 2.185.0 and 2.191.3 verified; a newer build is used with a warning, and only an unparsable or below-floor version is refused. The default single-account mode is unaffected by this gate.

## Remove an environment

Before removing an entry, switch to the default single account or another environment and wait for its active calls to finish. Removing an entry only removes its label from the management list. It does not sign out or delete official CLI sign-in files or other files a user may have added. To sign out, use a flow supported by the official CLI in that isolated environment.

## Local counters and privacy

Settings shows locally persisted request, input-token and output-token counters by account, model and day (retained for 90 days by default across restarts). These figures are local estimates rather than official billing statements; use the official usage page for authoritative billing information.

The plugin reads the official CLI sign-in status and `.info` identity/token fields inside each isolated environment only to display account identity, query official credit balances, run daily check-ins, and perform optional atomic token refresh. Sign-in data stays inside each isolated environment and is never copied across accounts. Labels, directories and credentials are never placed in model prompts; diagnostic logs use only a random environment ID and never record labels, directories or raw credential contents. Logs are never uploaded automatically.

If the account list or an environment directory is invalid, isolated account operations stop with an error instead of silently using the default account. If a lock file is left behind by a crashed process, the plugin safely reclaims it once the lock is older than 30 seconds and the holding PID is no longer alive; if another active process is updating the list, concurrent writes are rejected with an error.
