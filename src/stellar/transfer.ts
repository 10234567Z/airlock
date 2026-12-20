import { Operation, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { ensure } from '../core/values.ts';
import { address, token } from './network.ts';

// Construct the only contract call the wallet authorizes locally. A remote
// simulation can estimate resources but cannot choose the signed invocation.
export function transfer(from: string, to: string, amount: bigint) {
  return Operation.invokeContractFunction({
    contract: token, function: 'transfer',
    args: [address(from), address(to), nativeToScVal(amount, { type: 'i128' })],
  });
}

export function invocation(op: xdr.Operation) {
  ensure(op.body.type === 'invokeHostFunction', 'Expected a Soroban operation.');
  const call = op.body.invokeHostFunctionOp;
  ensure(call.hostFunction.type === 'hostFunctionTypeInvokeContract', 'Expected a contract call.');
  const rootInvocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      call.hostFunction.invokeContract,
    ),
    subInvocations: [],
  });
  return { rootInvocation, auth: call.auth };
}
