# Airlock

[Open wallet](https://10234567z.github.io/airlock/) ·
[Open relay](https://10234567z.github.io/airlock/relay/) ·
[Watch the two-minute demo](https://10234567z.github.io/airlock/demo/) ·
[View a settled payment][web]

Airlock is for people paying a shared Stellar deposit address from a passkey
wallet. Send Circle USDC with an exact memo and save a QR code so another
device can finish the transfer if the wallet goes offline.

Some deposit services use [one Stellar account for many customers](https://developers.stellar.org/docs/learn/encyclopedia/transactions-specialized/pooled-accounts-muxed-accounts-memos).
They look for a classic `payment` with a text memo or numeric ID to determine
who to credit. Stellar rejects transaction memos on contract invocations.
Airlock lets a smart wallet fund a temporary account whose only payment
goes to the chosen recipient with the approved memo. The relay pays the
network fee and cannot edit that payment.

**Stellar Testnet only.** Use Testnet addresses and assets. They have no
monetary value. Airlock does not connect to a commercial exchange or verify
how one credits customer accounts.

## How to run

For a first transfer, open [Receive in the relay](https://10234567z.github.io/airlock/relay/#receive)
and create a request. The public apps run in the browser and talk directly to
Stellar. To run the wallet with its own stoppable RPC gateway, use the local setup.

Install Node.js 22.18 or later and use a browser with discoverable ES256
passkeys, IndexedDB, Web Locks and Web Crypto Ed25519 support. Use `localhost`
for the local apps. Internet access is required. No environment variables, API keys,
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
   Testnet account and trustline. Enter a small amount such as `0.05`, generate
   a memo ID or enter text, then select **Create request → Open request in wallet**.
2. Create a passkey. If the wallet needs more USDC, the request offers to
   fill in the difference. Review the deposit amount, maximum exchange cost,
   network fee limit and any reserve for a new USDC trustline.
   Airlock uses USDC in the device's classic account first, then exchanges
   Friendbot XLM for the remainder on Stellar. The purchase and deposit are
   separate transactions. Keep the tab open until both settle. Wait for the
   deposit to finish before approving a transfer in another tab. If confirmation
   is interrupted, use **Check previous deposit**. If only the exchange
   settled, the USDC appears under your classic account. Select **Add USDC →
   Use available** to review a deposit using that balance.
3. Review the filled form. You can also paste a request into **Recipient
   address**, scan its QR or enter another Testnet recipient manually.
   Requests are unsigned. Verify the address, amount and memo type with the
   recipient. Select **Edit details** to change an import. If the same wallet
   has a transfer with these details in this browser, **Open saved transfer**
   to check its status. If you see **Check funding**, open that transfer
   before sending again. Choose **Use details again** only for an intentional
   repeat. Choose a delivery window and check the temporary XLM reserve and
   maximum setup fee. Select **Prepare transfer** to start the ledger
   countdown. Review the locked instructions and funding fee limit.
4. Choose **Save backup QR** and keep the file private. Approve with your
   passkey on the device that prepared the transfer. When the status reads
   **Ready to deliver**, you can share the transfer QR or copy its code.
   This QR is different from the recipient's request. Anyone with it can
   see the details and submit the approved transactions.
5. Select **Deliver payment** in either app. To use the independent relay,
   stop the wallet process, open the relay, then scan, upload or paste the
   code. **Receive** checks for a new deposit matching the address, amount,
   asset and typed memo. It shows the ledger and operation number for a match
   and hides the request QR. Any sender can pay.
6. If the payment remains undelivered at the cutoff ledger, choose **Return
   to wallet**. Returns require submission. After settlement, select
   **Release reserve** to close the empty transfer account. **Copy receipt
   link** shares the public payment details and transaction history.

**Lost connection during approval.** In the [relay](https://10234567z.github.io/airlock/relay/),
select **Load image** and choose the backup. The relay checks Stellar and
waits for funding. It cannot approve the transfer. Check this status before
starting another payment. In the original browser, **Checking funding**
means a transaction was signed and the wallet is checking whether it settled.
If approval becomes available again, review the details before signing.
If the transfer expires with no funding, release the reserve. If it expires
with USDC still locked, submit the return first.

**Receiving at a shared address.** In **Relay → Receive**, select **Publish
requirement** to ask compatible wallets to include a memo. Review the Testnet
XLM reserve and fee first. This optional [SEP-29 setting](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md)
applies to the whole address. Stellar still accepts payments without a memo.
Use a separate payment request for each deposit to check its type and value.

**Activity** stores transfer codes in this browser. Save a copy before
leaving the device. A passkey can reopen the contract wallet on the same
site. It cannot restore the browser's separate fee account or local history.
The receiver must accept payments from a temporary source account. Never
use a service that sends refunds back to the payment's source.

**Interrupted setup.** If you created a passkey and lost the connection
before the wallet opened, select **Finish wallet setup** in the same browser
profile. Keep the site data. Other open sign-in tabs on this site follow the
completed setup. Disconnecting closes the wallet in those tabs too.

**Fees and reserves.** Open **Wallet details** to see how much Testnet XLM
the classic account can spend. Preparing a transfer at a base reserve of
0.5 XLM holds 6 XLM. Stellar releases some as it consumes signers and the
rest when the transfer account closes. Network fees are spent separately.
The deposit confirmation and transfer receipts show the actual fees paid.

**Keeping a wallet active.** Stellar archives expired contract records.
Open **Wallet details** to see how long the wallet and its current USDC
balance entry remain active. Before expiry, **Extend storage** lets you
review the XLM fee and keep those records active for about 90 days. This
does not change transfer deadlines. Airlock cannot restore an archived
wallet or prevent a Testnet reset.

## Verify on Stellar

In the [recorded demo](https://10234567z.github.io/airlock/demo/), the wallet
server stops before Stellar confirms funding. A separate browser rejects a
copy of the backup with memo `4243`, then uses the original to deliver
[0.05 USDC with memo ID `4242`](https://horizon-testnet.stellar.org/transactions/0313dd18ea2ada007c7e418c2d2bb62264a3afac330ce7f075ea7ce82a09de41).
The relay also [returns a separate 0.02 USDC transfer](https://horizon-testnet.stellar.org/transactions/91aaca140a1d2f49819ac2243fe3f03b313e8383e76ae3af79a6f908be8db212)
one ledger after its cutoff. The demo page includes both receipts, English
captions and a transcript.

The test used Playwright, a virtual passkey and a test receiver. The wallet
and relay ran in separate Chromium processes on the same computer. The demo
enlarges screens, shortens waits and shows excerpts of the shell output.

The [shutdown test and evidence archive](https://github.com/10234567Z/airlock/releases/tag/v0.1.0-testnet)
follow a payment whose sender never received the funding response. Download
`airlock-testnet-evidence.zip`, extract it and open `release-49cead5/index.html`.
To inspect the payment in the live relay, choose **Load image** and select
`delivery.png`. The original backup opens the settled transfer. The archive
also includes an offline check of 116 saved Testnet transactions.

These read-only receipts fetch the original transactions from Stellar. No
wallet, passkey or local storage is needed to open them.

| Receipt | What to check |
| --- | --- |
| [Payment with a memo ID][numeric] | The classic payment carries the full 64-bit ID `9665877926850563980`. A different account paid the fee. |
| [Expired transfer][expiry] | The return settled after the cutoff and went back to the passkey wallet. |
| [Full receiving trustline][failed] | The payment failed on-chain. The subsequent return succeeded. |
| [Payment from the HTTPS wallet][web] | The signed origin is `https://10234567z.github.io`. The text memo preserves its spaces, accents and punctuation. |
| [Return after two failures][cleanup] | A full trustline blocked delivery. Stellar refused to close the funded account. The relay returned 0.081864 USDC and then released the reserve. |
| [Local wallet to public relay][remote] | The signed origin is `http://localhost:5273`. A Firefox session on the public relay paid for delivery and reserve release after the local server stopped. |
| [Recipient with a memo requirement][required] | The receiving account [published SEP-29](https://horizon-testnet.stellar.org/transactions/fb45b29ed959becbe1829512abcf43d3041c69475e1dcce80814755c3221ae7e) before receiving 0.0883028 USDC with memo ID `4407348668952135513`. |
| [Backup saved before approval][backup] | The wallet never received the [funding response](https://horizon-testnet.stellar.org/transactions/a24e2c8e4bac12098d00e76426d09706cef1a920b91cbd0d170770d0df2e3732). A new WebKit session loaded the backup in the public relay and delivered 0.0956108 USDC with memo ID `14275633601896468752`. |

The first three receipts come from a local run with wallet
`CCZ4JU744DNILFDMOBN75SOEPY6DXQUXRNIEADYFR5JCJH47RFGHWYH4`.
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
against Horizon and RPC without submitting transactions. It follows the USDC
from the wallet to the temporary account, then to the recipient or back to
the wallet. It also checks the memo, passkey approval, fee payers and
[reserve release](docs/protocol.md#fees-and-reserves).
Testnet resets can remove accounts and history.
The ledger records the transactions and fee payers. The browser tests below
reproduce the server shutdown and loss of the funding response.

## Development

| Command | Purpose |
| --- | --- |
| `npm run check` | Type-check the application and protocol tests. |
| `npm test` | Check amounts, memo encoding, transaction sequences and ledger windows offline. |
| `npm run build` | Build the standalone wallet and relay for HTTPS hosting in `dist/site`. |
| `npm run test:live` | Create Testnet accounts, stop the local wallet server and settle in a new browser. |
| `npm run test:site -- https://10234567z.github.io/airlock/` | Verify the hosted apps and receipts without submitting transactions. |
| `npm run test:hosted -- https://10234567z.github.io/airlock/` | Create disposable Testnet accounts and make a new payment through the public HTTPS apps. |
| `npm run test:accounts -- https://10234567z.github.io/airlock/` | Check wallet setup, trustlines, storage and SEP-29 changes across tabs using disposable Testnet accounts. |
| `npm run test:receive -- https://10234567z.github.io/airlock/` | Send two classic payments one stroop apart in a single Testnet transaction and check which operation fulfills a request. |

For browser tests, install Chromium with `npx playwright-core install chromium`
or set `CHROME` to an existing executable. The local live test starts processes
on ports 5273 and 5274. It recovers the wallet after erasing the test profile's
app data and fee key, closes a tab after an exchange and deposits the retained
USDC. It extends storage and verifies the fee, new expiry and unchanged wallet
and balance records. Two tabs then try to prepare the same request. Both must
open the same transfer with a single setup transaction.

During the next deposit, two more tabs check the pending transaction and
try to approve a transfer. The test checks that the passkey stays idle until
the interrupted deposit has been confirmed and reviewed. It then approves,
stops the wallet, checks that HTTP connections fail and verifies the memo,
balances, returns and released reserves.
Chromium provides a virtual WebAuthn authenticator and camera. The camera
input comes from the wallet's QR; funding, exchange quotes, transactions and
ledger reads use public Testnet services. Physical passkeys and cameras have
not been tested. Screenshots stay in `test-results/`.

The local and hosted wallet tests publish the receiving account’s memo requirement and
check it with the Stellar SDK. They compare the reviewed price limit with the
exchange operation and actual XLM spent. They also check deposit and funding
fees, the setup bid and the additional reserve against the wallet’s review.
The hosted test compares the downloaded QR before approval and after
funding, checks the backup during an RPC outage and verifies that a second
tab waits for the first approval. It reopens the paid request without a
second deposit. Append either or both options after the site URL:

- `--minimum` sends the smallest possible amount, `0.0000001` USDC.
- `--expire-funding` drops the first signed request before it reaches
  Stellar, reloads the wallet and waits about two minutes for the transaction
  deadline. It then approves again and completes the payment.

To run the shutdown test across browsers, install Firefox with
`npx playwright-core install firefox` and run `npm run test:live -- --firefox-relay`.
Chromium creates and approves the transfers. After the wallet server stops,
a new Firefox profile loads the downloaded QR images and settles on Testnet.
In one run, the same independent fee account paid for the
[delivery](https://horizon-testnet.stellar.org/transactions/0acb9a127454980767738d647f5fe646c1e92c2f6e23198c1380ceb07784fdcd),
[return after a failed payment](https://horizon-testnet.stellar.org/transactions/c4573c6210f851577d119af6c73b569ed20e2494151b4d0d8020baae447f10e7)
and [return after expiry](https://horizon-testnet.stellar.org/transactions/55d1884bdae99e90014bc34ae03ce82595ece1a65109ed56077dba4e252274f0).

To settle through the public relay after stopping the only local server, run
`npm run test:live -- --public-relay --firefox-relay`. Omit `--firefox-relay`
to scan the transfer through Chromium's virtual camera. The test verifies
the signed wallet origin and checks that the relay's displayed fee account
paid for settlement and reserve release. It fails if the new browser uses
the wallet site or calls a local HTTP service.

For a shutdown **during approval**, run
`npm run test:live -- --public-relay --backup`. Chromium saves the QR before
the passkey prompt. The test forwards the real funding request, withholds
the response from the wallet, then stops the server. The next browser
imports the saved image. To use WebKit for that step, install it with
`npx playwright-core install webkit` and append `--webkit-relay`. Chromium
still handles the passkey prompt.

See [How a transfer settles](docs/protocol.md) for the account permissions,
return sequence, signing model and compatibility requirements.

Airlock cannot undo delivery or correct a memo entered at approval. Issuer
restrictions, network changes, lost instructions or exhaustion of all three
return authorizations can strand funds. The implementation is unaudited.

## License

[MIT](LICENSE). The wallet uses the Stellar Development Foundation's
[SDP smart wallet](https://github.com/stellar/stellar-disbursement-platform-backend/tree/975e6519d3df68e477cff06fc0e672e1bae96e56/contracts/smart-wallet)
under Apache-2.0. Bundled dependency notices are available under **Licenses** in both apps.

[numeric]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GC47MUCDZLX2ETHXO3NYUK2P4OXOF4XEC4V3PT2UQAGV7V6CG2UUQO26:CCZ4JU744DNILFDMOBN75SOEPY6DXQUXRNIEADYFR5JCJH47RFGHWYH4:GCCIWMTXBVMZW5I3GNSRXJB7GQCAUYPVEESTTGYLQM2L6IWYSTBJB2TC:GDJNDEGT2XIQZ4HBU3WE2VC4RB2Q2DQ7IBCVF3GLSCV554CWD5H37NEY:0.0260085:6345898:6345958:I:39363635383737393236383530353633393830
[expiry]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GCIIPWGWUXEMKHN3EOOYV7NJZ6MBJHRXEIDOHXJVTF4CTE3IR2PHOD4G:CCZ4JU744DNILFDMOBN75SOEPY6DXQUXRNIEADYFR5JCJH47RFGHWYH4:GCCIWMTXBVMZW5I3GNSRXJB7GQCAUYPVEESTTGYLQM2L6IWYSTBJB2TC:GDJNDEGT2XIQZ4HBU3WE2VC4RB2Q2DQ7IBCVF3GLSCV554CWD5H37NEY:0.018692:6345896:6345908:T:30313962643639662D653037362D343235392D383435332D
[failed]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GA4Q5UVU3RSTMOAFZKUJBCHBHI2N6PDLF62765BOLAW3F4Q2IBB2IMYL:CCZ4JU744DNILFDMOBN75SOEPY6DXQUXRNIEADYFR5JCJH47RFGHWYH4:GCCIWMTXBVMZW5I3GNSRXJB7GQCAUYPVEESTTGYLQM2L6IWYSTBJB2TC:GDDFHG3Q6BH7UGNGJ44HTRIL7XJEXEBWT3ZGT7WQ4P5UZXDQVAETTITP:0.0409676:6345892:6345904:T:35313063646665662D616332332D343664662D38
[web]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GDX6BKILZFC2THRM563XYSMDO5JQYTZODDONGDPCL3YWPO3QVCTKP4LH:CAPEIZQXUXGTE4WMSHF7HAL3UP7ZFWW43MOR4RY4T73PX4MBIO65HQQ6:GB452DBIOPVKLBCMQOCSEYCRGUFKRPSXPQOM5VXPNJIG3CLGHNLTGG3Y:GCDARZ42KX6JXJTPJ4TEAUFNSVFNSQFLULTTHPSCV46THW3LFHN3KLXW:0.0549756:6346320:6346380:T:30302D62393438303162202F20636166C3A92B25
[cleanup]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GB35XKXTZSHCM47EC37OUOXZOLXPOLM7AVJ5LFGGMJHTPDFGCTKWV5F3:CBDXARHNETF7XHBTG6VNEM2B5TV6POUJARMGLOP2TM6YZ4BVCW6LNNHF:GAUX7M3G3FLHWB4W3K2KZOAMR7QWUZO6FQCRQ4B3KAC7XOALBC2BBC3R:GAVXRYQ77FYHGKBMFYCPPOJGGHMEEZZFKDHWENQB4MSN6R2KHSCADW46:0.081864:6346844:6346856:T:63623738616434322D323333332D346436372D61
[remote]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GAQWJR75GPCAOFJDO3AHFK5CT3KIUSXWRHA7QZQIMDUVMOSZFLDOXJE7:CDZOGFWQLHNJYYOT4UFQEI5YPJFGAVWXG3EWTBUAZKUWUTFWS73MBIYC:GB2WVQLEJIASQ5XT6D5RINGY4XAOLHXVBJPNJY6M3BMGVMHMTSJ7C6BM:GDRTKYOKO6HJOIQDFVOSQCAUNK2XUUZQP77EVBLQHTB5JIEMFVOI4ZWT:0.0544656:6347431:6347491:I:3134343538303235363131393036303531353038
[required]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GDSNVHUCI5IUBLAIK5ZYR37WK7GKYOQ3MLJ4MSJNXCCRWENY2WVFNOZE:CBSQKVUYZ6JE57RIFQQJFJU27RWZEQ5HNHX6DALUS6UGIHBNKCX2WFCF:GAMF4F2GDOOEJTJSXW7JHIMH6EOGLRFHXIYNXLKIUZT3MNUDHHJDYCQ5:GBI6XJ4BGK3IIA4ZYGKGITNWFJT2OMIGDW53WO7DESTUHWXAYQAJTS27:0.0883028:6347863:6347923:I:34343037333438363638393532313335353133
[backup]: https://10234567z.github.io/airlock/relay/#receipt/AIRLOCK:T1:GCYASMOAKCNRURL3NVR6WIR7CJRA3ZR4DLHLX2WBXHNOBFKPPVYXXLLS:CCINFKYJDWY7YI77JDPEZP5JL7HM6SPC33SJFF4LNOFV6EOKIA37ZB6Y:GCLN5KN2F6XLOLQMTYHIHJY7WCOKVWH6YGQ37IV5NBVME5P7WILUF5DG:GCLSD3YTOUYYBJTMBOOQYVDUPSLK75DNAOPX2JUALKTRBDF2222FMKIG:0.0956108:6348948:6349008:I:3134323735363333363031383936343638373532
