// node scripts/guard-check.mjs [OUT_FILE]
// Breaks each guard of the vault in a scratch copy and runs the test that protects it. Every one must turn red.
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
const V = 'src/PQLockVault.sol', P = 'src/PQVerifier.sol';
const digest = (tag, from, to) => [V, new RegExp(`(abi\\.encode\\(${tag}_TAG[^;]*?)${from}`), `$1${to}`];
const guards = [
  ['unlock time', 'test_RejectsUnlockBeforeTime', V, 'block.timestamp < l.unlockTime || ', ''],
  ['permanent never opens', 'test_PermanentLockNeedsSlhAndNeverOpens', V, ' || l.unlockTime == PERMANENT) revert NotUnlockedYet', ') revert NotUnlockedYet'],
  ['permanent needs SLH-DSA', 'test_PermanentLockNeedsSlhAndNeverOpens', V, 'if (unlockTime == PERMANENT && proof.slhDsaPk == 0) revert SlhDsaRequired();', ''],
  ['extend needs SLH-DSA', 'test_ExtendNeedsBothSchemesAndVoidsOldSignatures', V, '        if (proof.slhDsaPk == 0) revert SlhDsaRequired();\n', ''],
  ['extend only moves later', 'test_CannotShortenOrOverflowTheLock', V, 'if (newUnlockTime <= l.unlockTime) revert BadUnlockTime();', ''],
  ['ML-DSA signature checked', 'test_RejectsBadSignatures', V, 'if (!PQVerifier.mlDsa65(proof.mlDsaPk, proof.mlDsaSig, digest)) revert BadMlDsaSignature();', ''],
  ['registered ML-DSA key only', 'test_RejectsBadSignatures', V, 'if (keccak256(proof.mlDsaPk) != l.mlDsaPkHash) revert WrongKey();', ''],
  ['two-key lock needs both keys', 'test_TwoKeyLockNeverOpensWithOneSignature', V, 'if (l.slhDsaPk != proof.slhDsaPk) revert WrongKey();', ''],
  ['SLH-DSA signature checked', 'test_TwoKeyLockNeverOpensWithOneSignature', V, 'if (proof.slhDsaPk != 0 && ', 'if (false && '],
  ['key proven at lock time', 'test_LockNeedsProofOfKey', V, '_verify(lockDigest(msg.sender, token, amount, unlockTime, proof.slhDsaPk), proof);', ''],
  ['registration bound to creator', 'test_CopiedProofCannotRegisterTheKeyForAnotherWallet', ...digest('LOCK', 'creator, ', '')],
  ['release bound to chain', 'test_SignatureIsBoundToVaultAndChain', ...digest('UNLOCK', 'block\\.chainid, ', '')],
  ['release bound to vault', 'test_SignatureIsBoundToVaultAndChain', ...digest('UNLOCK', 'address\\(this\\), ', '')],
  ['release bound to lock id', 'test_SignatureForOneLockDoesNotOpenAnother', ...digest('UNLOCK', ' id,', '')],
  ['release bound to recipient', 'test_RejectsBadSignatures', ...digest('UNLOCK', ' to,', '')],
  ['release used once', 'test_PartialReleaseFreesCappedTokenAndCannotReplay', ...digest('UNLOCK', ' l\\.amount,', '')],
  ['re-entry on lock', 'test_ReentrantTokenCannotDoubleCount', V, /(function lock\([^{]*?)nonReentrant/, '$1'],
  ['re-entry on release', 'test_HostileTokenCannotReenterRelease', V, /(function unlock\([^{]*?)nonReentrant/, '$1'],
  ['lock ids are unique', 'test_PagesThroughLocks', V, 'id = _locks.length;', 'id = _locks.length / 2;'],
  ['taxed deposit counts what arrived', 'test_FeeOnTransferCreditsOnlyWhatArrived', V, 'if (received > amount) received = amount;', 'received = amount;'],
  ['surcharge stays in its lock', 'test_SurchargeIsPaidByTheLockBeingReleased', V, 'if (left < expected) extra = expected - left;', ''],
  ['fee starts at zero', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, 'uint256 public lockFee;', 'uint256 public lockFee = 1;'],
  ['fee is capped', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, ' || fee > MAX_LOCK_FEE', ''],
  ['only the admin sets the fee', 'test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly', V, 'msg.sender != ADMIN || fee >', 'fee >'],
  ['only the admin sets the badge', 'test_IdentitySBTHookIsSetOnceByDeployer', V, 'msg.sender != ADMIN || identitySBT', 'identitySBT'],
  ['badge is set once', 'test_IdentitySBTHookIsSetOnceByDeployer', V, 'identitySBT != address(0) || sbt', 'sbt'],
  ['release never pays the fee receiver', 'test_FeeReceiverCannotBlockRelease', V, '        emit Unlocked(id,', '        if (lockFee > 0) Address.sendValue(feeRecipient, 0);\n        emit Unlocked(id,'],
  ['no admin withdraw', 'test_NoUpgradePathAndNoNewEntryPoint', V, '    function lockCount()', '    function rescue(address t) external {\n        if (msg.sender == ADMIN) IERC20(t).safeTransfer(ADMIN, 1);\n    }\n\n    function lockCount()'],
  ['no delegatecall', 'test_NoUpgradePathAndNoNewEntryPoint', V, '        identitySBT = sbt;', '        identitySBT = sbt;\n        (bool ok,) = sbt.delegatecall("");\n        ok;'],
  ['precompile revert refuses', 'test_EveryOtherPrecompileAnswerRefusesRelease', P, 'return ok && ', 'return '],
  ['precompile answer is one word', 'test_EveryOtherPrecompileAnswerRefusesRelease', P, 'out.length == 32 && ', ''],
  ['precompile answer is exactly 1', 'test_EveryOtherPrecompileAnswerRefusesRelease', P, 'uint256(bytes32(out)) == 1', 'uint256(bytes32(out)) != 0'],
];
const run = promisify(execFile);
const root = resolve('.progress/guard-check');
const queue = guards.entries();
const lines = [];
let bad = 0;
const started = Date.now();
await Promise.all([0, 1, 2].map(async (w) => {
  const dir = `${root}/${w}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of ['src', 'test', 'scripts', 'out', 'cache', 'foundry.toml', 'remappings.txt', 'package.json']) cpSync(f, `${dir}/${f}`, { recursive: true, preserveTimestamps: true });
  for (const f of ['lib', 'node_modules']) symlinkSync(resolve(f), `${dir}/${f}`);
  for (const [i, [name, test, file, from, to]] of queue) {
    const original = readFileSync(file, 'utf8');
    const broken = original.replace(from, to);
    if (broken === original) throw new Error('guard not found in source: ' + name);
    writeFileSync(`${dir}/${file}`, broken);
    const args = ['test', '-j', '1', '--match-test', test + '\\b'];
    const { stdout, stderr } = await run('forge', args, { cwd: dir, maxBuffer: 1e8 }).catch((e) => e);
    writeFileSync(`${dir}/${file}`, original);
    // only a failing assertion counts: a compile error or an RPC error is not a red test
    const red = stdout.split('\n').find((l) => l.startsWith('[FAIL') && l.includes(test) && !/rpc|http|error sending|ffi|429/i.test(l));
    if (!red) bad++;
    lines[i] = red ? `RED   ${name}\n      ${red.slice(0, 220)}` : `CHECK ${name}\n      ${(stdout + stderr).slice(-600)}`;
  }
}));
const report = [...lines, `${guards.length - bad} of ${guards.length} broken guards turned their test red, ${Math.round((Date.now() - started) / 1000)}s`].join('\n');
console.log(report);
if (process.argv[2]) writeFileSync(process.argv[2], report + '\n');
process.exit(bad ? 1 : 0);
