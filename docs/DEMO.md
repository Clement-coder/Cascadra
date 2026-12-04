# Cascadra demo walkthrough

A script for a 3–4 minute screen recording. Each step says what to show and what to say. Steps 1–5 work today with no deployment; steps 6–8 need the testnet contracts from [DEPLOYMENT.md](DEPLOYMENT.md).

Before recording: use a browser with MetaMask on Base Sepolia, clear the dashboard's history (Settings → Data → Clear history), and close other tabs.

## 1. The problem (20 s)

**Show:** the landing page as it animates in.

**Say:** "DeFi protocols depend on each other across chains. When one gets into trouble, the damage spreads before anyone can react by hand. Cascadra watches for that, works out where it will spread, and protects what is exposed, automatically and on-chain."

## 2. Connect (10 s)

**Show:** click **Connect wallet**, approve in MetaMask, land on the dashboard.

**Say:** "The dashboard is only available with a connected wallet."

## 3. Simulate an incident (60 s)

**Show:** **Simulate incident** → severity 90% → **Run simulation**. Let the topology light up, then point at the gauge, the response tiers and "destinations verified".

**Say:** "Market A, the origin, hits 90% risk. Cascadra calculates how much reaches each dependent market. The Guardian Vault gets 72.9%, which means halving its exposure. The governance escalator gets a queued proposal. Market E does not depend on A, so it is never touched."

## 4. Acknowledgement gating (40 s)

**Show:** **Simulate incident** again, choose the **revert** scenario. Point at the failed branch and the markets waiting downstream, then **Retry**.

**Say:** "Every market must confirm its action before Cascadra moves to the markets after it. When one fails, everything downstream waits instead of acting on a false assumption. After a retry, the cascade completes."

## 5. Evidence (20 s)

**Show:** **Incidents** (the execution log), then **Evaluation**.

**Say:** "Every request and receipt is logged. Evaluation compares Cascadra's targeted response with blanket and threshold policies under the same inputs."

## 6. The vault (40 s, testnet)

**Show:** **Vault**. Point at "What Cascadra is watching": live Aave utilization and the risk score. Deposit a small amount, then withdraw part of it.

**Say:** "This is your Tier 1 vault on Base Sepolia. Cascadra reads the Aave reserve itself. Nobody types in the risk score, and a watcher on Reactive Network rechecks it whenever the reserve changes. If risk crosses a tier, the vault locks withdrawals, halves exposure, or in an emergency sends everything back to you."

## 7. Governance (30 s, testnet)

**Show:** **Governance**. Point at a proposal's timelock countdown, **Execute** and **Veto**.

**Say:** "Serious cases are escalated, not decided for the community. Cascadra files a proposal with a 1-hour emergency or 24-hour timelock, and the owner can veto it."

## 8. Real incident (optional, 30 s, testnet)

**Show:** **Incidents** → **On-chain incidents**, with a real incident's status and verified receipts. Open one transaction on the explorer.

**Say:** "This one happened on-chain: detected on Base, coordinated on Reactive Lasna, applied and confirmed on the destinations."

## Close (10 s)

**Say:** "When risk appears somewhere, Cascadra traces where it will spread, protects your funds right away, escalates serious cases to the community, and checks every step worked before taking the next."
