methods {
    function getThreshold() external returns (uint256) envfree;
    function nonce() external returns (uint256) envfree;
    function isOwner(address) external returns (bool) envfree;
    function checkSignatures(address, bytes32, bytes) external envfree;
    function checkNSignatures(address, bytes32, bytes, uint256) external envfree;

    // harnessed
    function signatureSplitPublic(bytes,uint256) external returns (uint8,bytes32,bytes32) envfree;
    function getCurrentOwner(bytes32, uint8, bytes32, bytes32) external returns (address) envfree;
    function getSignatureType(uint8) external returns (uint256) envfree;
    function getSignatureTypeMask(address) external returns (uint256) envfree;
    function getTransactionHashPublic(address, uint256, bytes, Enum.Operation, uint256, uint256, uint256, address, address, uint256) external returns (bytes32) envfree;
    // needed for the getTransactionHash ghost for the execTransaction <> signatures rule

    // summaries
    function SignatureDecoder.signatureSplit(bytes memory signatures, uint256 pos) internal returns (uint8,bytes32,bytes32) => signatureSplitGhost(signatures,pos);
    function Safe.checkContractSignature(address, bytes32, bytes memory, uint256) internal => NONDET;
    // needed for the execTransaction <> signatures rule
    function Safe.getTransactionHash(
        address to,
        uint256 value,
        bytes calldata data,
        Enum.Operation operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address refundReceiver,
        uint256 _nonce
    ) internal returns (bytes32) => CONSTANT;

    // optional
    function execTransaction(address, uint256, bytes, Enum.Operation, uint256, uint256, uint256, address, address, bytes) external returns (bool);
}

definition MAX_UINT256() returns uint256 = 0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff;

persistent ghost mapping(bytes => mapping(uint256 => uint8)) mySigSplitV;
persistent ghost mapping(bytes => mapping(uint256 => bytes32)) mySigSplitR;
persistent ghost mapping(bytes => mapping(uint256 => bytes32)) mySigSplitS;

function signatureSplitGhost(bytes signatures, uint256 pos) returns (uint8,bytes32,bytes32) {
    return (mySigSplitV[signatures][pos], mySigSplitR[signatures][pos], mySigSplitS[signatures][pos]);
}

// checkNSignatures called once for each signature is equivalent to calling checkSignatures with
// both signatures concatenated
rule checkSignatures() {
    bytes32 dataHash;
    address executor;
    bytes signaturesAB;
    bytes signaturesA;
    bytes signaturesB;
    uint8 vA; bytes32 rA; bytes32 sA;
    uint8 vB; bytes32 rB; bytes32 sB;
    uint8 vAB1; bytes32 rAB1; bytes32 sAB1;
    uint8 vAB2; bytes32 rAB2; bytes32 sAB2;
    vA, rA, sA = signatureSplitPublic(signaturesA, 0);
    vB, rB, sB = signatureSplitPublic(signaturesB, 0);
    vAB1, rAB1, sAB1 = signatureSplitPublic(signaturesAB, 0);
    vAB2, rAB2, sAB2 = signatureSplitPublic(signaturesAB, 1);
    require to_mathint(signaturesAB.length) == signaturesA.length + signaturesB.length;

    require vA == vAB1 && rA == rAB1 && sA == sAB1;
    require vB == vAB2 && rB == rAB2 && sB == sAB2;
    require vA != 0 && vB != 0;
    require !isOwner(currentContract);
    require getThreshold() == 2;
    require getCurrentOwner(dataHash, vA, rA, sA) < getCurrentOwner(dataHash, vB, rB, sB);

    checkNSignatures@withrevert(executor, dataHash, signaturesA, 1);
    bool successA = !lastReverted;
    checkNSignatures@withrevert(executor, dataHash, signaturesB, 1);
    bool successB = !lastReverted;

    checkSignatures@withrevert(executor, dataHash, signaturesAB);
    bool successAB = !lastReverted;

    assert (successA && successB) <=> successAB, "checkNSignatures called twice separately must be equivalent to checkSignatures";
}

// a signature of a type that is blocked by the signature type mask of its owner is rejected
// Note that this rule needs precise bitwise operations (the mask check `&`s with a non-constant operand), which are too
// expensive for the other rules in this spec, so it is run separately with `signaturesMask.conf`.
rule blockedSignatureTypeIsRejected() {
    bytes32 dataHash;
    address executor;
    bytes signatures;
    uint8 v; bytes32 r; bytes32 s;
    v, r, s = signatureSplitPublic(signatures, 0);
    address owner = getCurrentOwner(dataHash, v, r, s);
    require getSignatureTypeMask(owner) & getSignatureType(v) != 0;

    checkNSignatures@withrevert(executor, dataHash, signatures, 1);

    assert lastReverted, "signature with a blocked type must be rejected";
}

// This rule doesn't run because of a prover error at the moment.
rule ownerSignaturesAreProvidedForExecTransaction(
        address to,
        uint256 value,
        bytes data,
        Enum.Operation operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address refundReceiver,
        bytes signatures
    ) {
    uint256 nonce = nonce();
    bytes32 transactionHash = getTransactionHashPublic(
        to,
        value,
        data,
        operation,
        safeTxGas,
        baseGas,
        gasPrice,
        gasToken,
        refundReceiver,
        nonce
    );

    env e;

    checkSignatures@withrevert(e.msg.sender, transactionHash, signatures);
    bool checkSignaturesOk = !lastReverted;

    execTransaction(e, to, value, data, operation, safeTxGas, baseGas, gasPrice, gasToken, refundReceiver, signatures);

    assert checkSignaturesOk, "transaction executed without valid signatures";
}
