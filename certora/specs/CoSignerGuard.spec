/* A specification of the co-signer guard */

methods {
    function coSigners(address) external returns (address) envfree;

    // The Safe calling the guard.
    function _.nonce() external => nonceSummary(calledContract) expect uint256;
    function _.getTransactionHash(
        address to,
        uint256 value,
        bytes data,
        Enum.Operation operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address refundReceiver,
        uint256 _nonce
    ) external => transactionHashSummary(calledContract, _nonce) expect bytes32;

    // The co-signer.
    function _.isValidSignature(bytes32 hash, bytes signature) external
        => isValidSignatureSummary(calledContract, hash) expect bytes4;
}

// ---- Ghosts and summaries ----------------------------------------------------

// The nonce of each Safe.
ghost mapping(address => uint256) ghostNonce;

// The transaction hash of each Safe and nonce (the other transaction parameters are fixed for a rule).
ghost mapping(address => mapping(uint256 => bytes32)) ghostTransactionHash;

// The last co-signature check.
ghost bool ghostCoSignatureChecked;
ghost address ghostCoSignatureSigner;
ghost bytes32 ghostCoSignatureHash;
ghost bytes4 ghostCoSignatureResult;

function nonceSummary(address safe) returns uint256 {
    return ghostNonce[safe];
}

function transactionHashSummary(address safe, uint256 nonce) returns bytes32 {
    return ghostTransactionHash[safe][nonce];
}

function isValidSignatureSummary(address signer, bytes32 hash) returns bytes4 {
    bytes4 result;
    ghostCoSignatureChecked = true;
    ghostCoSignatureSigner = signer;
    ghostCoSignatureHash = hash;
    ghostCoSignatureResult = result;
    return result;
}

// ---- Rules ------------------------------------------------------------------

// `setCoSigner` sets the co-signer for the caller, and only for the caller.
rule setCoSignerSetsCallerCoSigner(env e, address coSigner, address other) {
    require other != e.msg.sender;
    address otherBefore = coSigners(other);

    setCoSigner(e, coSigner);

    assert coSigners(e.msg.sender) == coSigner;
    assert coSigners(other) == otherBefore;
}

// Only a Safe can change its own co-signer.
rule onlySafeChangesItsCoSigner(method f, env e, calldataarg args, address safe) {
    address before = coSigners(safe);

    f(e, args);

    assert coSigners(safe) != before => f.selector == sig:setCoSigner(address).selector && e.msg.sender == safe;
}

// A Safe without a co-signer does not require a co-signature.
rule checkTransactionWithoutCoSigner(env e, calldataarg args) {
    require coSigners(e.msg.sender) == 0;
    require !ghostCoSignatureChecked;

    checkTransaction(e, args);

    assert !ghostCoSignatureChecked;
}

// If a Safe has a co-signer, a transaction is only allowed if the co-signer returned the EIP-1271 magic value for the
// hash of the transaction, signed with the previous nonce (the Safe increments its nonce before calling the guard).
rule checkTransactionRequiresCoSignature(env e, calldataarg args) {
    address coSigner = coSigners(e.msg.sender);
    require coSigner != 0;
    require ghostNonce[e.msg.sender] > 0;
    bytes32 safeTxHash = ghostTransactionHash[e.msg.sender][assert_uint256(ghostNonce[e.msg.sender] - 1)];
    require !ghostCoSignatureChecked;

    checkTransaction(e, args);

    assert ghostCoSignatureChecked;
    assert ghostCoSignatureSigner == coSigner;
    assert ghostCoSignatureHash == safeTxHash;
    assert ghostCoSignatureResult == to_bytes4(0x1626ba7e);
}
