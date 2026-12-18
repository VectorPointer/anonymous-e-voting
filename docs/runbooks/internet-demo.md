# Internet Demo Checklist

## Day -7: Hosts, DNS, TLS, Firewall

- Provision ISEGO, company and auditor hosts.
- Create DNS records for Backend, DKG relay, TrusteeRouter and Besu RPC if exposed.
- Install TLS certificates on public endpoints.
- Open only required ports: HTTPS, WireGuard, DKG relay, TrusteeRouter WS and private Besu peer ports over WireGuard.
- Create explicit config files from `config/examples/*.env.example`.

## Day -5: WireGuard

- Run `pti ops blockchain init-network --config ./ops/isego.env` on ISEGO.
- Run `pti ops blockchain bootstrap-node --config ./external/company.env` and `pti ops blockchain bootstrap-node --config ./external/auditor.env` on external hosts.
- Exchange `node-registration.json` files.
- Run `pti ops network wireguard generate --config ./ops/isego.env --out ./wg-configs`.
- Install configs and verify peer connectivity.

## Day -3: Election And Contracts

- Prepare the Besu election with `pti ops blockchain prepare-election --config ./ops/isego.env`.
- Send signed bundles to external operators.
- Start ISEGO and external Besu nodes.
- Register the chain in Relayer using `pti ops blockchain register-relayer-chain --config ./ops/isego.env`.
- Verify `pti ops blockchain check-election --config ./ops/isego.env` succeeds.

## Day -2: DKG

- Start DKG from ISEGO with `pti ops ceremonies start-dkg --config ./ops/isego.env`.
- External operators run their `pti ops ceremonies join-dkg --config ./external/*.env` commands.
- Confirm the DKG public artifact is imported into Backend.

## Day -1: End-To-End Test

- Cast at least one controlled test vote from the internet path.
- Verify Backend, Relayer, Besu RPC and Frontend health.
- Confirm logs do not print secrets.
- Confirm rollback contacts and emergency stop commands.

## Day 0: Operation

- Keep ISEGO operator, company operator and auditor operator on call.
- Monitor Backend, Relayer, TrusteeRouter and Besu nodes.
- Avoid config changes during the voting window unless an incident requires it.
- When voting closes, run `pti ops blockchain close-election-chain --config ./ops/isego.env` after Backend is in `TALLYING`, then run `pti ops ceremonies open-tally --config ./ops/isego.env` and external `pti ops ceremonies join-tally --config ./external/*.env` commands.

## Day +1: Audit

- Run `pti ops blockchain finalize-election-chain --config ./ops/isego.env` on ISEGO after Backend is `CLOSED`.
- Run external archive scripts on company and auditor hosts.
- Store signed tarballs, manifests, logs and checksums in the audit location.
- Record final command history and operator notes.
