# Airlock

[Open wallet](https://10234567z.github.io/airlock/) ·
[Open relay](https://10234567z.github.io/airlock/relay/) ·
[View a settled payment](https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GC47MUCDZLX2ETHXO3NYUK2P4OXOF4XEC4V3PT2UQAGV7V6CG2UUQO26:CCZ4JU744DNILFDMOBN75SOEPY6DXQUXRNIEADYFR5JCJH47RFGHWYH4:GCCIWMTXBVMZW5I3GNSRXJB7GQCAUYPVEESTTGYLQM2L6IWYSTBJB2TC:GDJNDEGT2XIQZ4HBU3WE2VC4RB2Q2DQ7IBCVF3GLSCV554CWD5H37NEY:0.0260085:6345898:6345958:I:39363635383737393236383530353633393830)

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

For a first transfer, open [Receive in the relay](https://10234567z.github.io/airlock/relay/#receive)
and create a request. The public apps run in the browser and talk directly to
Stellar. To run the wallet with its own stoppable RPC gateway, use the local setup.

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
   Testnet account and trustline. Enter an amount, generate a memo ID or
   enter text, then select **Create request → Open request in wallet**.
2. Create a passkey. Select **Add USDC** and review the price.
   Airlock uses USDC in the device's classic account first, then exchanges
   Friendbot XLM for the remainder on Stellar.
3. Review the filled form. You can also paste a request into **Recipient
   address**, scan its QR or enter another Testnet recipient manually.
   Check the memo type. Choose a delivery window, select
   **Prepare transfer**, review the locked instructions and approve with your
   passkey. Preparation starts the ledger countdown.
4. Save the **transfer QR** or copy its code. This is different from the
   recipient's payment request. Anyone with the transfer code can see the
   details and submit the approved transactions.
5. Select **Deliver payment** in either app. To use the independent relay,
   stop the wallet process, open the relay, then scan, upload or paste the
   code. **Receive** checks the last 30 payment operations for a new deposit
   matching the address, amount, asset and typed memo. Any sender can pay.
6. If the payment remains undelivered at the cutoff ledger, choose **Return
   to wallet**. Returns require submission. After settlement, select
   **Release reserve** to close the empty transfer account. **Copy receipt
   link** shares the public payment details and transaction history.

**Activity** stores transfer codes in this browser. Save a copy before
leaving the device. A passkey can reopen the contract wallet on the same
site. It cannot restore the browser's separate fee account or local history.

## Verify on Stellar

This run used wallet `CCZ4JU744DNILFDMOBN75SOEPY6DXQUXRNIEADYFR5JCJH47RFGHWYH4`.
After approval, the wallet server was stopped. A fresh browser used the
independent relay to submit all three settlements.

- [Wallet deployment](https://horizon-testnet.stellar.org/transactions/3918286055da1cc84c1db5470307fc8a441b22b726b8a13a3daa49a9c8c6ab82),
  [USDC purchase](https://horizon-testnet.stellar.org/transactions/c76cdf7dd872beed9998edba4f07ff042ddaba8ecdc6dd43367390c453d25574)
  and [wallet deposit](https://horizon-testnet.stellar.org/transactions/a4232b0bfb5fcfc35e58a725ecdce749926e577ab81a28ee914b51a11da2d224)
- [Locked instructions](https://horizon-testnet.stellar.org/transactions/28982f8fe850950c09c333c09f6fe5b9db3734518ef1feeb2dc916b1fb2b7c7b),
  [passkey authorization](https://horizon-testnet.stellar.org/transactions/f94f4d2623a321bff4e478c8375ad1f3baa9d0579cbb11670dc677ab8e189647)
  and [classic USDC payment with numeric memo](https://horizon-testnet.stellar.org/transactions/1283d12e37457acff233160a16c3960e37c1f288149e4b8663ba1f041d0c42e4)
- [Return after expiry](https://horizon-testnet.stellar.org/transactions/27663d79da014f638de4f12b7d92279134910db6281247c7a34764a9e945103b)
- [Failed payment to a full trustline](https://horizon-testnet.stellar.org/transactions/751cccac66a9404aca80fc4a68720b096c0f84b0d7d5b612af9018e3c0fd9430)
  and [confirmed return](https://horizon-testnet.stellar.org/transactions/949c728af31f87d29ab392a64207e5a2452d23ca795c1013c227b302ec105ba2)

In a separate run on the public HTTPS site, the wallet
[approved 0.0549756 USDC](https://horizon-testnet.stellar.org/transactions/24d62c4f39128e38f2ce80a90136349205bd7e39f2bde50ca1ffc702c48ea83d).
Another browser scanned the QR, [delivered the payment](https://horizon-testnet.stellar.org/transactions/4af2ec6e5737e47f2b3cb7161098d527b948871eba54fd16d10aca46a7bea45b)
with the exact text `00-b94801b / café+%` and [released the reserve](https://horizon-testnet.stellar.org/transactions/14ff9519eba7e78272194b82bc6931a1a131544ca49929edf74b77f160e027ee).

Run `npm run verify` to check the [public transfer codes](docs/receipts.json)
against Horizon and RPC. This is read-only. Testnet resets can remove accounts
and history. The ledger proves payment terms and fee payers. Reproduce the
server shutdown with the browser test below.

## Development

| Command | Purpose |
| --- | --- |
| `npm run check` | Type-check the application and protocol tests. |
| `npm test` | Check amounts, memo encoding, transaction sequences and ledger windows offline. |
| `npm run build` | Build the standalone wallet and relay for HTTPS hosting in `dist/site`. |
| `npm run test:live` | Create fresh Testnet accounts and run payments through the browser. |
| `npm run test:site -- https://10234567z.github.io/airlock/` | Verify the hosted apps and receipts without submitting transactions. |

For either browser test, install Chromium with `npx playwright-core install chromium`
or set `CHROME` to an existing executable. The live test starts processes
on ports 5273 and 5274. It recovers the wallet after erasing the test profile's
app data and fee key, stops the wallet, checks that HTTP connections fail,
then verifies the memo, destination balance, returns and released reserves.
Chromium provides a virtual WebAuthn authenticator and camera. The camera
input comes from the wallet's QR; funding, exchange quotes, transactions and
ledger reads use public Testnet services. Screenshots stay in `test-results/`.

See [How a transfer settles](docs/protocol.md) for the account permissions,
return sequence, signing model and compatibility requirements.

Airlock cannot undo delivery or correct a memo entered at approval. Issuer
restrictions, network changes, lost instructions or exhaustion of all three
return authorizations can strand funds. The implementation is unaudited.

## License

[MIT](LICENSE). The wallet uses the Stellar Development Foundation's
[SDP smart wallet](https://github.com/stellar/stellar-disbursement-platform-backend/tree/975e6519d3df68e477cff06fc0e672e1bae96e56/contracts/smart-wallet)
under Apache-2.0. Bundled dependency notices are available under **Licenses** in both apps.
