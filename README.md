# Airlock

Send Circle USDC from a passkey wallet to a classic Stellar account with an
exact memo. Save a QR code so another device can finish the transfer if the
wallet goes offline.

Airlock is for wallet users and integrations that need a classic `payment`
operation with a text memo or numeric ID. The recipient sees a standard Stellar
payment. The relay pays the network fee and cannot edit the payment.

**Stellar Testnet only.** Use Testnet addresses and assets. They have no
monetary value. Airlock does not connect to a commercial exchange or verify
how one credits customer accounts.

## How to run

Install Node.js 22.18 or later and use a browser with passkeys, IndexedDB and
Web Crypto Ed25519 support. Chrome with a platform or phone passkey works on
`localhost`. Internet access is required. No environment variables, API keys,
seed phrases, local blockchain or browser extensions are needed.

```sh
git clone https://github.com/10234567Z/airlock.git
cd airlock
npm ci
npm start
```

| Service | Address | Purpose |
| --- | --- | --- |
| Wallet | [localhost:5173](http://localhost:5173) | Create a passkey wallet, add USDC and authorize a transfer. |
| Relay | [localhost:5174](http://localhost:5174) | Verify a transfer code, deliver a payment or submit a return. |

Use `npm run wallet` and `npm run relay` in separate terminals to stop each
independently. Optional `AIRLOCK_WALLET_PORT` and `AIRLOCK_RELAY_PORT` override
the two ports. Set both consistently. Browser storage is scoped to the origin.

## Make a transfer

1. In **Relay → Receive**, enable USDC deposits. This activates a classic
   Testnet account and trustline. Enter an amount and memo, then create a
   payment request. You can also use an existing Testnet recipient.
2. In **Wallet**, create a passkey. Select **Add USDC** and review the price.
   Airlock uses USDC in the device's classic account first, then exchanges
   Friendbot XLM for the remainder on Stellar.
3. Paste the request into **Recipient address**, scan its QR or enter the
   details manually. Check the memo type. Choose a delivery window, select
   **Prepare transfer**, review the locked instructions and approve with your
   passkey. Preparation starts the ledger countdown.
4. Save the **transfer QR** or copy its code. This is different from the
   recipient's payment request. Anyone with the transfer code can see the
   details and submit the approved transactions.
5. Select **Deliver payment** in either app. To use the independent relay,
   stop the wallet process, open the relay, then scan, upload or paste the
   code. **Receive** shows the incoming payment and actual memo.
6. If the payment remains undelivered at the cutoff ledger, choose **Return
   to wallet**. Returns require submission. After settlement, select
   **Release reserve** to close the empty transfer account.

**Activity** stores transfer codes in this browser. Save a copy before
leaving the device. A passkey can reopen the contract wallet on the same
site. It cannot restore the browser's separate fee account or local history.

## Verify on Stellar

These are public Testnet transactions made with Airlock:

- [Passkey wallet deployment](https://horizon-testnet.stellar.org/transactions/abe3ff712419ce92f24acea258d061403108b16c8b300c29d54a311d52b510e6)
- [Classic USDC payment with a numeric memo](https://horizon-testnet.stellar.org/transactions/f30c95e03715e7c7a429587b81257885571b82a7656f995c2e6e9e78cec2946b)
- [Return after expiry](https://horizon-testnet.stellar.org/transactions/d03f12c55bb7d90659212d290d293bd721a37ee2d993f9aff6b4cb17745dbca8)
- [Failed payment to a full trustline](https://horizon-testnet.stellar.org/transactions/7f0226913c1d520eea8213afe0a66ae4d6870965bc887edf2c4d22f25cbc5c4e)
  and [confirmed return](https://horizon-testnet.stellar.org/transactions/8173ad6f53ee4ac76beec412405566054a872fe6aef95ff282660f620a82d971)

Testnet resets can remove accounts and history. `npm test` runs offline
protocol checks; `npm run check` checks TypeScript. `npm run build` produces
standalone wallet and relay sites in `dist/site` for HTTPS hosting.

Airlock cannot undo delivery or correct a memo entered at approval. Issuer
restrictions, network changes, lost instructions or exhaustion of all three
return authorizations can strand funds. The implementation is unaudited.

## License

[MIT](LICENSE). The wallet uses the Stellar Development Foundation's
[SDP smart wallet](https://github.com/stellar/stellar-disbursement-platform-backend/tree/975e6519d3df68e477cff06fc0e672e1bae96e56/contracts/smart-wallet)
under Apache-2.0. Bundled dependency notices are available under **Licenses** in both apps.
