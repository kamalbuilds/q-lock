// node scripts/guard-check.mjs [OUT_FILE]
// Breaks each guard of the vault in a scratch copy and runs the test that protects it. Every one must turn red.
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
const V = 'src/PQLockVault.sol', P = 'src/PQVerifier.sol';
const digest = (tag, from) => [V, new RegExp(`(\\b${tag}_TAG,\\s[^;]*?)${from}`), '$1'];
const guards = [
  ['unlock time', 'test_RejectsUnlockBeforeTime', V, 'block.timestamp < l.unlockTime || ', ''],
  ['permanent never opens', 'test_PermanentLockNeverOpens', V, ' || l.unlockTime == PERMANENT) revert NotUnlockedYet', ') revert NotUnlockedYet'],
  ['every lock registers a second key', 'test_EveryLockRegistersBothKeys', V, 'if (proof.slhDsaPk == 0) revert SlhDsaRequired();', ''],
  ['second key cannot be swapped', 'test_EveryLockRegistersBothKeys', V, ' || proof.slhDsaPk != l.slhDsaPk', ''],
  ['registered ML-DSA key only', 'test_BothSignaturesAndBothKeysAreNeeded', V, 'keccak256(proof.mlDsaPk) != l.mlDsaPkHash || ', ''],
  ['ML-DSA signature checked', 'test_BothSignaturesAndBothKeysAreNeeded', V, 'if (!PQVerifier.mlDsa65(proof.mlDsaPk, proof.mlDsaSig, digest)) revert BadMlDsaSignature();', ''],
  ['SLH-DSA signature checked', 'test_BothSignaturesAndBothKeysAreNeeded', V, 'if (!PQVerifier.slhDsa128s(proof.slhDsaPk, proof.slhDsaSig, digest)) revert BadSlhDsaSignature();', ''],
  ['real ML-DSA signature checked live', 'test_Live_RejectsBadSignatures', V, 'if (!PQVerifier.mlDsa65(proof.mlDsaPk, proof.mlDsaSig, digest)) revert BadMlDsaSignature();', ''],
  ['real SLH-DSA signature checked live', 'test_Live_ExtendWithPQSignatures', V, 'if (!PQVerifier.slhDsa128s(proof.slhDsaPk, proof.slhDsaSig, digest)) revert BadSlhDsaSignature();', ''],
  ['extend only moves later', 'test_CannotShortenOrOverflowTheLock', V, 'if (newUnlockTime <= l.unlockTime) revert BadUnlockTime();', ''],
  ['keys proven at lock time', 'test_LockNeedsProofOfBothKeys', V, '_verify(lockDigest(msg.sender, token, amount, unlockTime, mlDsaPkHash, proof.slhDsaPk, deadline), proof);', ''],
  ['ML-DSA key named in the lock message', 'test_MlDsaKeyCannotBeSwappedAtLockTime', ...digest('LOCK', 'mlDsaPkHash,\\s*')],
  ['registration bound to creator', 'test_CopiedProofCannotRegisterTheKeyForAnotherWallet', ...digest('LOCK', 'creator,\\s*')],
  ['release bound to chain', 'test_SignatureIsBoundToVaultAndChain', ...digest('UNLOCK', 'block\\.chainid,\\s*')],
  ['release bound to vault', 'test_SignatureIsBoundToVaultAndChain', ...digest('UNLOCK', 'address\\(this\\),\\s*')],
  ['release bound to lock id', 'test_SignatureForOneLockDoesNotOpenAnother', ...digest('UNLOCK', '\\bid,\\s*')],
  ['release bound to recipient', 'test_BothSignaturesAndBothKeysAreNeeded', ...digest('UNLOCK', '\\bto,\\s*')],
  ['release used once', 'test_PartialReleaseFreesCappedTokenAndCannotReplay', ...digest('UNLOCK', 'l\\.amount,\\s*')],
  ['extend voids old releases', 'test_ExtendVoidsOldReleases', ...digest('UNLOCK', 'l\\.unlockTime,\\s*')],
  ['release voids old extends', 'test_PartialReleaseVoidsAnUnusedExtend', ...digest('EXTEND', 'l\\.amount,\\s*')],
  ['lock requests expire', 'test_FailedLockCannotBeReplayedAfterItsDeadline', V, /(function lock\([\s\S]*?)if \(block\.timestamp > deadline\) revert Expired\(\);/, '$1'],
  ['lock deadline is signed', 'test_FailedLockCannotBeReplayedAfterItsDeadline', ...digest('LOCK', ',\\s*deadline')],
  ['extend and release requests expire', 'test_FailedExtendCannotBeReplayedAfterItsDeadline', V, /(function _open\([\s\S]*?)if \(block\.timestamp > deadline\) revert Expired\(\);/, '$1'],
  ['extend bound to lock id', 'test_ExtendForOneLockDoesNotMoveAnother', ...digest('EXTEND', '\\bid,\\s*')],
  ['extend refuses milliseconds', 'test_CannotShortenOrOverflowTheLock', V, '_checkUnlockTime(newUnlockTime);', ''],
  ['re-entry on extend', 'test_HostileTokenCannotExtendDuringARelease', V, /(function extend\([^{]*?)nonReentrant/, '$1'],
  ['recipient is somebody', 'test_RecipientCannotBeNobodyOrTheVault', V, 'to == address(0) || ', ''],
  ['recipient is not the vault', 'test_RecipientCannotBeNobodyOrTheVault', V, ' || to == address(this)', ''],
  ['tokens have to arrive', 'test_NothingArrivingMakesNoLock', V, 'if (received == 0) revert NothingReceived();', ''],
  ['an NFT has to arrive', 'test_NothingArrivingMakesNoLock', V, 'if (IERC721(token).ownerOf(tokenId) != address(this)) revert NothingReceived();', ''],
  ['rounding goes against the released lock', 'testFuzz_CutBalanceIsSharedFairlyToTheLastUnit', V, 'Math.Rounding.Ceil', 'Math.Rounding.Floor'],
  ['longest lock is 100 years', 'test_LimitsAreTheDocumentedOnes', V, '36500 days', '36501 days'],
  ['fee receiver is somebody', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, ' || recipient == address(0)', ''],
  ['extend deadline is signed', 'test_FailedExtendCannotBeReplayedAfterItsDeadline', ...digest('EXTEND', ', deadline')],
  ['release deadline is signed', 'test_FailedReleaseCannotBeReplayedAfterItsDeadline', ...digest('UNLOCK', ', deadline')],
  ['digests match the offchain ones', 'test_DigestsMatchTheOnesSignedOffchain', V, 'PQLockVault.extend.v1', 'PQLockVault.extend.v2'],
  ['re-entry on lock', 'test_ReentrantTokenCannotDoubleCount', V, /(function lock\([^{]*?)nonReentrant/, '$1'],
  ['re-entry on release', 'test_HostileTokenCannotReenterRelease', V, /(function unlock\([^{]*?)nonReentrant/, '$1'],
  ['lock ids are unique', 'test_PagesThroughLocks', V, 'id = _locks.length;', 'id = _locks.length / 2;'],
  ['taxed deposit counts what arrived', 'test_FeeOnTransferCreditsOnlyWhatArrived', V, 'if (received > amount) received = amount;', 'received = amount;'],
  ['surcharge stays in its lock', 'test_SurchargeIsPaidByTheLockBeingReleased', V, 'return left < due ? due - left : 0;', 'return 0;'],
  ['open locks are covered by the balance', 'invariant_OpenLocksNeverExceedTheVaultsBalance', V, 'return left < due ? due - left : 0;', 'return 0;'],
  ['surcharge on a shrunk balance stays in its lock', 'test_SurchargeOnAShrunkBalanceLeavesTheOthersTheirShare', V, 'return taken > amount ? taken - amount : 0;', 'return 0;'],
  ['yield pays for rounding first', 'test_YieldCoversRoundingOnAFullRelease', V, 'uint256 due = owedBefore - amount;', 'uint256 due = held - amount;'],
  ['owed follows every release', 'invariant_OpenLocksNeverExceedTheVaultsBalance', V, 'owed[token] -= extra;', ''],
  ['silent token keeps the lock open', 'test_InertTransferKeepsTheLockOpen', V, 'if (left >= held) revert NothingSent();', 'if (left >= held) return 0;'],
  ['silent NFT keeps the lock open', 'test_InertNFTKeepsTheLockOpen', V, 'if (IERC721(token).ownerOf(amount) == address(this)) revert NothingSent();', ''],
  ['a shrunk balance is shared', 'test_ShrinkIsSharedByAllLocks', V, 'bool short = held < owedBefore;', 'bool short = false;'],
  ['no deposit into a hole', 'test_ShrinkIsSharedByAllLocks', V, /if \(balanceBefore < owed\[token\]\) revert UnsupportedToken\(\);/, ''],
  ['unannounced NFT refused', 'test_NFTWithoutERC165IsRefused', V, 'uint256(bytes32(out)) == uint160(msg.sender)', 'false'],
  ['ownerOf probe has a gas cap', 'test_WrappedNativeLocksAtNormalGas', V, 'staticcall{gas: 30_000}', 'staticcall'],
  ['fee starts at zero', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, 'uint256 public lockFee;', 'uint256 public lockFee = 1;'],
  ['fee is capped', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, 'fee > MAX_LOCK_FEE || ', ''],
  ['only the owner sets the fee', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, 'recipient) external onlyOwner', 'recipient) external'],
  ['only the owner sets the badge', 'test_IdentitySBTHookIsSetOnceByOwner', V, 'sbt) external onlyOwner', 'sbt) external'],
  ['badge is set once', 'test_IdentitySBTHookIsSetOnceByOwner', V, 'identitySBT != address(0) || sbt', 'sbt'],
  ['owner is named at deploy', 'test_OwnerIsGivenAtDeployAndHandedOverInTwoSteps', V, 'Ownable(owner_)', 'Ownable(owner_ == address(0) ? owner_ : msg.sender)'],
  ['release never pays the fee receiver', 'test_FeeReceiverCannotBlockRelease', V, '        address token = l.token;', '        if (lockFee > 0) Address.sendValue(feeRecipient, 0);\n        address token = l.token;'],
  ['lock event is complete', 'test_EventsRebuildTheLockList', V, 'unlockTime, isNFT, mlDsaPkHash', 'unlockTime, false, mlDsaPkHash'],
  ['release event says what is left', 'test_EventsRebuildTheLockList', V, 'emit Unlocked(id, token, to, amount, remaining);', 'emit Unlocked(id, token, to, amount, 0);'],
  ['no withdraw for the owner', 'test_NoUpgradePathAndNoNewEntryPoint', V, '    function lockCount()', '    function rescue(address t) external onlyOwner {\n        IERC20(t).safeTransfer(msg.sender, 1);\n    }\n\n    function lockCount()'],
  ['no delegatecall', 'test_NoUpgradePathAndNoNewEntryPoint', V, '        identitySBT = sbt;', '        identitySBT = sbt;\n        (bool ok,) = sbt.delegatecall("");\n        ok;'],
  ['precompile revert refuses', 'test_EveryOtherPrecompileAnswerRefusesRelease', P, 'return ok && ', 'return '],
  ['precompile answer is one word', 'test_EveryOtherPrecompileAnswerRefusesRelease', P, 'out.length == 32 && ', ''],
  ['precompile answer is exactly 1', 'test_EveryOtherPrecompileAnswerRefusesRelease', P, 'uint256(bytes32(out)) == 1', 'uint256(bytes32(out)) != 0'],
  ['ML-DSA key length', 'test_KeyAndSignatureLengthsAreExact', P, 'pk.length != 1952 || ', ''],
  ['ML-DSA signature length', 'test_KeyAndSignatureLengthsAreExact', P, ' || sig.length != 3309', ''],
  ['SLH-DSA signature length', 'test_KeyAndSignatureLengthsAreExact', P, 'if (sig.length != 7856) return false;', ''],
];
const run = promisify(execFile);
const root = resolve('.progress/guard-check');
const queue = [[-1, ['control', '', V]], ...guards.entries()].values();
const lines = [];
let bad = 0, control = false;
const started = Date.now();
await Promise.all([0, 1, 2, 3].map(async (w) => {
  const dir = `${root}/${w}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of ['src', 'test', 'scripts', 'out', 'cache', 'foundry.toml', 'remappings.txt', 'package.json']) cpSync(f, `${dir}/${f}`, { recursive: true, preserveTimestamps: true });
  for (const f of ['lib', 'node_modules']) symlinkSync(resolve(f), `${dir}/${f}`);
  for (const [i, [name, test, file, from, to]] of queue) {
    const original = readFileSync(file, 'utf8');
    const broken = i < 0 ? original : original.replace(from, to);
    if (i >= 0 && broken === original) throw new Error('guard not found in source: ' + name);
    writeFileSync(`${dir}/${file}`, broken);
    const args = ['test', '-j', '1', ...(i < 0 ? [] : ['--match-test', test + '\\b'])];
    const { stdout, stderr } = await run('forge', args, { cwd: dir, maxBuffer: 1e8 }).catch((e) => e);
    writeFileSync(`${dir}/${file}`, original);
    if (i < 0) {
      // a test that is red on the unbroken contract proves nothing
      control = stdout.includes(' 0 failed') && !stdout.includes('[FAIL');
      if (!control) console.log(stdout.slice(-1500));
      continue;
    }
    // only a failing assertion counts: a compile error or an RPC error is not a red test
    const red = stdout.split('\n').find((l) => l.startsWith('[FAIL') && (l.includes(test) || test.startsWith('invariant')) && !/rpc|http|error sending|ffi|429/i.test(l));
    if (!red) bad++;
    lines[i] = red ? `RED   ${name}\n      ${red.slice(0, 220)}` : `CHECK ${name}\n      ${(stdout + stderr).slice(-600)}`;
  }
}));
const report = [...lines, `unbroken contract: ${control ? 'all tests green' : 'NOT GREEN'}\n${guards.length - bad} of ${guards.length} broken guards turned their test red, ${Math.round((Date.now() - started) / 1000)}s`].join('\n');
console.log(report);
if (process.argv[2]) writeFileSync(process.argv[2], report + '\n');
process.exit(bad || !control ? 1 : 0);
