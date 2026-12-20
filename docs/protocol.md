# How a transfer settles

## When to use Airlock

A passkey wallet sends USDC through the Stellar Asset Contract. Since
[Protocol 25](https://developers.stellar.org/docs/learn/encyclopedia/transactions-specialized/pooled-accounts-muxed-accounts-memos#supported-operations),
Stellar rejects a transaction that combines `InvokeHostFunction` and a
transaction memo. A muxed address works when the receiver reads a numeric ID
from a contract event. Airlock serves receivers that look for a classic
`payment` with an ID or text memo, such as an invoice number with leading zeros.

Before using a receiving service, confirm that it accepts funds from a
temporary address. The account that sends the classic payment is **not** the
user's wallet. Do not use this route where the service requires a registered
source, rejects third-party payments or sends refunds to the source address.

## Accounts

| Account | Authority |
| --- | --- |
| Passkey wallet (`C`) | Stellar's SDP smart wallet checks a P-256 WebAuthn assertion. Its upgrade administrator is the contract itself. |
| Browser account (`G`) | A non-exportable Ed25519 private key in IndexedDB pays fees and reserves. The account also receives classic deposits and buys Testnet USDC. |
| Transfer account (`G`) | A fresh key signs setup once. The same transaction disables that key and installs exact pre-authorized transaction hashes. |
| Relay account (`G`) | A separate browser key wraps an authorized transaction in a fee bump. It has no spending authority on the wallet or transfer account. |

The asset is [Circle's Stellar Testnet USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses),
issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.
The SDK derives its Stellar Asset Contract from the asset and Testnet passphrase.
Amounts use integer stroops. Memo IDs stay decimal strings through the full
unsigned 64-bit range. Text is limited to 28 UTF-8 bytes.

## Wallet storage

The wallet reads its contract instance and USDC balance from the same ledger.
The earlier live-until ledger determines the time remaining in **Wallet
details**. A new wallet can have an instance without a USDC balance entry.
The shared wallet Wasm has its own lifetime. It was
[extended separately on Testnet](https://horizon-testnet.stellar.org/transactions/127f621672a1e362031948ce38f53fdcd58a82c8be7ff8e7dfdfb57f7401256a)
through ledger 7,902,572.

**Extend storage** prepares a single `ExtendFootprintTTL` operation for
1,555,200 ledgers from inclusion, about 90 days at five seconds per ledger.
The browser checks the read-only keys, duration, payer and maximum fee.
Only the wallet instance and its existing USDC balance entry may be included.
Before signing, Airlock rechecks the entries' lifetimes, the classic
account sequence and the transaction deadline. The classic account pays
the fee. No passkey signature is required. Airlock reads the lifetimes again
because Stellar skips missing or archived entries even if the transaction
succeeds.

The [extension for the public relay example](https://horizon-testnet.stellar.org/transactions/5affa132c3e5c00b96f1c10c36732b9a6295c9f035eb6d014ca0abd0793a2e71)
kept both records active through ledger 7,902,670. The wallet signer and
USDC balance stayed unchanged. An extension cannot recover archived entries.
See Stellar's [state archival rules](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival).

## Payment requests

The relay can publish [SEP-29](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md)
for its classic receiving address. The device signs one `ManageData` operation
to set `config.memo_required` to the ASCII digit `1`. The entry holds one
base reserve until it is removed. Airlock checks the current reserve, account
sequence and existing data before signing and reads the setting back after
confirmation. It leaves unrecognized values untouched.

Compatible wallets can detect a missing memo before submitting a payment.
Stellar does not enforce this convention, and the flag cannot specify which
memo to use. Airlock shows the flag during approval and always requires a memo.
The recipient checks the exact type and value using a payment request.

`npm run verify` checks the [published entry](https://horizon-testnet.stellar.org/accounts/GBI6XJ4BGK3IIA4ZYGKGITNWFJT2OMIGDW53WO7DESTUHWXAYQAJTS27/data/config.memo_required)
and the [resulting payment](https://horizon-testnet.stellar.org/transactions/fa97570df8f3a1f5f381e69d8899efa957c042fb975402037761de1156762cb8).
It passes two unsigned envelopes to the SDK’s `checkMemoRequired` method.
The approved payment passes. Removing the memo causes `AccountRequiresMemoError`.
This comparison makes no submissions.

Receive creates an unsigned [`web+stellar:pay` request](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md).
Airlock accepts only a fixed amount, classic destination, Circle Testnet USDC,
explicit Testnet network passphrase and `MEMO_ID` or `MEMO_TEXT`. It rejects
callbacks, additional fields and ambiguous memo encodings. Use `%20` for
spaces and `%2B` for a plus. Choose text for identifiers with leading zeros.
Opening a request never authorizes payment. Use **Inspect memo bytes** on the
request and in the wallet to compare text in hexadecimal if a character is
hard to distinguish or missing from a font. **Inspect on-chain instructions**
shows the same encoding at approval and on the receipt.

The receiving browser saves the request and the last closed ledger at creation.
It checks the latest 30 payment operations, including the transaction memo.
If that page no longer covers the request, it also checks the first 200
operations after the saved ledger. An incomplete search with no match hides
the QR. A match requires a successful classic payment from a different account
with the exact destination, amount, asset, memo type and value. Any sender
can fulfill the request. Previously shared copies remain usable; recipients
should allocate a distinct memo to each request.

After a match, other tabs in the same browser profile hide the payment
controls and recheck Stellar. If a delayed history page omits a previously
seen match, Airlock keeps the QR hidden and offers a retry. A saved observation
alone cannot confirm a deposit. **New request** starts a fresh ledger window.

Several payments can share a transaction hash and memo. Airlock uses the
[Horizon operation ID](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0035.md)
to locate the individual payment. It recomputes the Testnet transaction hash
from the envelope and checks that operation, its result, and the encoded memo.
If the evidence disagrees, the request stays hidden until it can be checked.
For example, this [three-operation transaction](https://horizon-testnet.stellar.org/transactions/ef2f8fce31473867cd5fa9586642a7c4bccad8e16c826f67125d15560ba4c4bf/operations)
exchanged XLM for USDC and then paid the same recipient twice. Operation 2
sent 0.0201158 USDC. Only operation 3 matched the 0.0201157 USDC request.

Opening a saved request can start another payment. The sending browser looks
for transfers from this wallet with the same recipient, amount, memo type and
exact memo value. If there is a match, it checks the latest transfer on Stellar
and offers a link to it before suggesting a deposit or preparing a new account.
Preparation takes the same fee-account lock as deposits and checks the journal
again. **Use details again** applies only to the current draft. A newly
signed funding transaction in another tab cancels that choice. While the
latest matching transfer has a signed attempt and an empty account awaiting
funding, open that transfer to check its status. Other devices, different
browser profiles and cleared site data are outside this check.

## Adding USDC

The browser gets a direct, strict-receive quote from Stellar for any shortfall
in its classic USDC balance. The maximum XLM cost includes a 1% price allowance
rounded down to whole stroops. Network fees are separate. An exchange and a
wallet deposit are separate transactions.
If only the exchange succeeds, the USDC remains in the classic account.
The dashboard reads the classic trustline and the wallet balance at the same
ledger. It displays them separately. A new quote uses the classic balance
first.

The first purchase may open a USDC trustline. The deposit review shows the
additional base reserve for this trustline separately from the maximum XLM
price. Airlock requires 10 XLM beyond the price limit and reserves to
cover fees and future transfers. It rechecks the account sequence, USDC
balance, reserve and price deadline before submitting the purchase.
The purchase uses the next sequence after the reviewed ledger read. The
deposit uses the sequence immediately after that, or the first one when no
purchase is needed. Neither step adopts an intervening transaction's sequence.

In a public Testnet run, the tab closed after a
[purchase of 0.0385121 USDC](https://horizon-testnet.stellar.org/transactions/cf1934363d4397e4e60fadb81f063ef7c463cfaaa4ba5bf88bb414d68f310cad).
The next tab [deposited 0.0184011 USDC](https://horizon-testnet.stellar.org/transactions/3112eccdb7fc9b3249dd8d7322cc83e7dc2f81077d34e023fad2d4682412fe1b)
directly. For the [second deposit of 0.0292228 USDC](https://horizon-testnet.stellar.org/transactions/8f6d0ee39cfc442b87379e8ae321f2ee34ec4593a48974bb34aff1c331140a19),
it used the remaining 0.020111 USDC and
[bought 0.0091118 USDC](https://horizon-testnet.stellar.org/transactions/fa46332c80f61375e9508657a97eda4428f8665a171c9903f2728efa29bc0f4f).
The wallet then [paid its own classic account](https://horizon-testnet.stellar.org/transactions/b52b224a2dccf1ec2ffcd0efc2911a17672ce8de6d97a325fbb1713d7f5e7be0)
the total 0.0476239 USDC with memo ID `18446744073709551615`.

The tab holds a Web Lock for the classic account across both steps. Another
tab can follow the hashes but cannot clear an active record, queue a second
deposit or start a passkey approval. Closing the tab releases the lock.
Wallet deployment, storage extensions, trustline creation, transfer setup
and SEP-29 changes also take the lock for the account they use. A relay
fee bump uses the transfer account's sequence, so settlement is independent
of the sender's lock.

Before submitting a purchase or deposit the browser saves its hash and
time bound. After an interruption, the wallet looks up that hash in RPC
and falls back to Horizon.
It checks the returned envelope, result and fee bump inner hash when present.
An absent record alone cannot establish failure. The wallet waits for a
confirmation or a closed ledger past the deadline, then asks the user to
review balances. It never repeats the interrupted submission on reload.

## Fees and reserves

**Wallet details** reads the classic fee account and both USDC balances at
one ledger. Stellar's [minimum balance formula](https://developers.stellar.org/docs/build/guides/transactions/sponsored-reserves#effect-on-minimum-balance)
is `(2 + subentries + sponsoring − sponsored) × base reserve`. The available
XLM balance excludes this minimum and outstanding selling liabilities.
Airlock reads the base reserve from Horizon's ledger summary or the RPC
ledger header. Before setup it rechecks the reserve and compares the fee
bid with the displayed maximum. At least 1 XLM must remain available to
cover the separate funding transaction.

Airlock caps each contract deposit or passkey funding transaction at 1 XLM.
The deposit review adds 0.0001 XLM to the fee limit for an exchange and
another 0.0001 XLM if the same transaction opens the trustline. The fee
limit is a ceiling. For example, the
[purchase of 0.0856681 USDC](https://horizon-testnet.stellar.org/transactions/c76cdf7dd872beed9998edba4f07ff042ddaba8ecdc6dd43367390c453d25574)
spent 0.0388052 XLM on the exchange and 0.00002 XLM in fees. The
[wallet deposit](https://horizon-testnet.stellar.org/transactions/a4232b0bfb5fcfc35e58a725ecdce749926e577ab81a28ee914b51a11da2d224)
cost 0.0683974 XLM, bringing total fees to 0.0684174 XLM.

At [ledger 6,347,863](https://horizon-testnet.stellar.org/ledgers/6347863), Stellar
had a base reserve of 0.5 XLM. The [14-operation setup](https://horizon-testnet.stellar.org/transactions/beaeccdcc10b3248ea7e0f8fce7e4e20f1640731f4bae869a60f607c342597fa)
bid 0.0014 XLM and paid 0.00014 XLM. Its [sponsorships](https://horizon-testnet.stellar.org/transactions/beaeccdcc10b3248ea7e0f8fce7e4e20f1640731f4bae869a60f607c342597fa/effects?limit=100)
held 6 XLM: two units for the account, one for the trustline and nine for
signers. The payment consumed one signer, releasing 0.5 XLM. The
[close](https://horizon-testnet.stellar.org/transactions/c7a9973e78295e920128a080e25a96dfdb7f6bf79a6785cda8b916da71536d00/effects?limit=100)
consumed its own signer and removed the seven unused signers, trustline and
account, releasing the remaining 5.5 XLM. `npm run verify` compares the
signer hashes with the sponsorship effects for each example.

## Approval

1. Read the recipient's USDC trustline and remaining capacity. The sender
   sponsors a new account with zero XLM and a trustline capped at the payment
   amount. Setup installs nine signers, each with weight one. The master
   weight becomes zero; every threshold is one.
2. Read the account back from RPC. Verify its thresholds, trustline limit,
   initial sequence, empty balance and complete signer set. Account creation
   has a four-ledger window. Its actual ledger determines its initial sequence.
3. The browser constructs the exact USDC transfer from the contract wallet to
   the locked account. The passkey signs this invocation with a fresh nonce,
   Testnet network ID, wallet address and expiry. The wallet's authorization
   binds the transfer account; its locked signers bind the recipient and memo.
4. Recheck ledger state after the passkey prompt. Simulate with authentication
   enforced. Store the public instructions before broadcasting. Wait for a
   confirmed transaction before reporting settlement.

Before sending the signed funding transaction, the wallet saves its hash
and time bound. A second tab checks that record under the fee-account lock
before opening a passkey prompt. Closing the first tab releases the lock
but leaves the record in place. If confirmation is interrupted, the wallet
waits for an included result or a closed ledger past the time bound. An
explicit rejection or included failure permits another review. After a
timeout, a new approval still requires an empty account, unused payment
signer and enough ledgers before the transfer cutoff. Nothing is resubmitted
automatically.

## Handoff

The `AIRLOCK:T1` code carries the transfer, wallet, sponsor and recipient
addresses, amount, creation window start, cutoff and typed memo. It contains
no private key. The version fixes the network, asset, operations, resource
budgets and sequence rules. The relay reconstructs the envelopes locally and
compares the hashes to the account signers. It never sponsors arbitrary XDR
from the scanner.

**Save backup QR** downloads the same instructions before approval. Keep
the file private until Stellar confirms funding: an early submission can
consume the payment signer on an unfunded account. A saved funding hash
only identifies an attempted submission. The wallet waits for the locked
USDC balance before displaying the QR and sharing controls.

If the wallet loses its connection, load the backup in the relay. The
relay checks the account on Stellar. It cannot produce a missing approval
and does not attempt delivery against an empty balance. Anyone who sees
the code can submit the authorized transactions. Stellar verifies the inner
transaction even when another account pays the outer fee.

## Sequence and recovery

Let `B` be the largest possible starting sequence of the transfer account.
The ledger, rather than the device clock, determines which action is valid.

| Slot above B | Instruction | Conditions |
| --- | --- | --- |
| 1 | One classic payment | Before the cutoff; exact destination, amount and memo. |
| 2 | Close after payment | Payment included and setup window ended. |
| 3 | Close unused account | At or after cutoff. |
| 4, 6, 8 | USDC transfer back to the passkey wallet | At or after cutoff. Attempts two and three require inclusion of the previous return. |
| 5, 7, 9 | Close after return | Requires inclusion of the corresponding return. |

The first return accepts either the original sequence or one advanced by a
failed payment. An included failure consumes its signer. Two additional
return envelopes have larger fixed resource budgets. The relay simulates a
return before submission and stops if the budget is inadequate. A failure
before inclusion leaves the same attempt available.

Closing removes the trustline and merges the account to the sponsor. A
nonempty trustline blocks both operations atomically. Cleanup slots precede
the next return, so a failed close cannot skip it. Each successful close
releases the remaining sponsorship.
If a payment attempt consumes its signer before funding, Airlock checks the
included failure and zero balance, prevents approval and offers cleanup.

The live test deliberately submits the three return transactions against an
[unfunded transfer account](https://horizon-testnet.stellar.org/accounts/GC5EI6XZYAPSJIOYVRV5XNM6XJEEJJOEK6JXB7K5ZGQ23YGIAVZZCJWS/transactions?include_failed=true&order=asc).
Each included failure advanced the sequence. The final close released the
reserve. This checks signer consumption and cleanup with zero USDC at risk.
`npm run verify` also checks that this history cannot produce a payment receipt.

## Read-only receipts

Opening a receipt requires no key or browser storage. The relay reads the
transfer account's transactions from Horizon, checks their envelope hashes,
fees and results, and reconstructs the setup and settlement. For a fee bump
it checks the inner transaction hash and requires both results to agree.
Every successful transaction must have one successful result for each
operation in the envelope, in the same order. The code supplies the terms only.

For the published examples, `npm run verify` checks Horizon's balance changes
for each successful funding and return. In the expired transfer, compare the
`asset_balance_changes` in the [funding operation](https://horizon-testnet.stellar.org/transactions/95715a61768d671186de5eec2069570acd667be9e857c133912af89c11367b52/operations)
and [return operation](https://horizon-testnet.stellar.org/transactions/27663d79da014f638de4f12b7d92279134910db6281247c7a34764a9e945103b/operations).
Both moved 0.018692 USDC. The `from` and `to` addresses are reversed.

The passkey check separately reads the wallet's current Wasm hash,
administrator and signer from RPC. It rebuilds the Testnet authorization
challenge from the funding call and verifies the WebAuthn signature, origin,
relying party, user presence and verification flags. The signed origin
identifies the site reported in the assertion. It does not attest to a
physical device or identify the user. A signer change or archived wallet
can prevent this check even when the payment remains in Horizon.

## Limits

- Local wallet and relay processes have separate origins. The public static
  build uses separate browser keys and journals on one origin. All scripts
  on that origin share a browser security boundary. Use a dedicated, trusted
  host for deployments. Public transaction data includes the signed origin.
- A return requires an available fee payer and the transfer instructions.
  Issuer restrictions, archived entries, higher resource costs or repeated
  failures may prevent recovery. The signer set cannot be edited later.
- Unsolicited USDC sent to an empty transfer account can obstruct closure.
  Stray XLM goes to the sponsor on merge. Never reuse a transfer address.
- Losing a passkey can make the contract balance inaccessible. Losing browser
  data removes the separate fee key and transfer history. Secure the browser
  profile, retain the QR and use a trusted origin.
- Testnet resets erase state. Horizon can lag RPC. Receipt verification reads
  up to 100 transactions from the transfer account's creation window. Missing
  history or excessive unrelated traffic can prevent verification.
