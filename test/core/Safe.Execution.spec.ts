import { expect } from "chai";
import hre from "hardhat";
import { Signer } from "ethers";
import { deployContractFromSource, getMock, getMultiSend, getSafe } from "../utils/setup";
import {
    safeApproveHash,
    buildSignatureBytes,
    executeContractCallWithSigners,
    buildSafeTransaction,
    executeTx,
    calculateSafeTransactionHash,
    buildContractCall,
    executeTxWithSigners,
    safeSignTypedData,
    SafeTransaction,
} from "../../src/utils/execution";
import { buildMultiSendSafeTx } from "../../src/utils/multisend";

import { chainId } from "../utils/encoding";

describe("Safe", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        const signers = await hre.ethers.getSigners();
        const [user1] = signers;
        const setterSource = `
            contract StorageSetter {
                function setStorage(bytes3 data) public {
                    bytes32 slot = 0x4242424242424242424242424242424242424242424242424242424242424242;
                    /* solhint-disable no-inline-assembly */
                    /// @solidity memory-safe-assembly
                    assembly {
                        sstore(slot, data)
                    }
                    /* solhint-enable no-inline-assembly */
                }
            }`;
        const storageSetter = await deployContractFromSource(user1, setterSource);
        const TestNativeTokenReceiver = await hre.ethers.getContractFactory("TestNativeTokenReceiver");
        const nativeTokenReceiver = await TestNativeTokenReceiver.deploy();

        const reverterSource = `
            contract Reverter {
                function revert() public {
                    require(false, "Shit happens");
                }
            }`;
        const reverter = await deployContractFromSource(user1, reverterSource);
        return {
            safe: await getSafe({ owners: [user1.address] }),
            reverter,
            storageSetter,
            nativeTokenReceiver,
            signers,
        };
    });

    describe("execTransaction", () => {
        it("should revert if too little gas is provided", async () => {
            const { safe, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const tx = buildSafeTransaction({ to: safeAddress, safeTxGas: 1000000, nonce: await safe.nonce() });
            const signatureBytes = buildSignatureBytes([await safeApproveHash(user1, safe, tx, true)]);

            const txPromise = safe.execTransaction(
                tx.to,
                tx.value,
                tx.data,
                tx.operation,
                tx.safeTxGas,
                tx.baseGas,
                tx.gasPrice,
                tx.gasToken,
                tx.refundReceiver,
                signatureBytes,
                { gasLimit: 1000000 },
            );

            await expect(txPromise).to.be.revertedWith("GS010");
        });

        it("should emit event for successful call execution", async () => {
            const { safe, storageSetter, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const storageSetterAddress = await storageSetter.getAddress();
            const txHash = calculateSafeTransactionHash(
                safeAddress,
                await buildContractCall(storageSetter, "setStorage", ["0xbaddad"], await safe.nonce()),
                await chainId(),
            );
            await expect(executeContractCallWithSigners(safe, storageSetter, "setStorage", ["0xbaddad"], [user1]))
                .to.emit(safe, "ExecutionSuccess")
                .withArgs(txHash, 0);

            await expect(
                await hre.ethers.provider.getStorage(safeAddress, "0x4242424242424242424242424242424242424242424242424242424242424242"),
            ).to.be.eq("0x" + "".padEnd(64, "0"));

            await expect(
                await hre.ethers.provider.getStorage(
                    storageSetterAddress,
                    "0x4242424242424242424242424242424242424242424242424242424242424242",
                ),
            ).to.be.eq("0x" + "baddad".padEnd(64, "0"));
        });

        it("should emit event for failed call execution if safeTxGas > 0", async () => {
            const { safe, reverter, signers } = await setupTests();
            const [user1] = signers;
            await expect(executeContractCallWithSigners(safe, reverter, "revert", [], [user1], false, { safeTxGas: 1 })).to.emit(
                safe,
                "ExecutionFailure",
            );
        });

        it("should emit event for failed call execution if gasPrice > 0", async () => {
            const { safe, reverter, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            // Fund refund
            await user1.sendTransaction({ to: safeAddress, value: 10000000 });
            await expect(executeContractCallWithSigners(safe, reverter, "revert", [], [user1], false, { gasPrice: 1 })).to.emit(
                safe,
                "ExecutionFailure",
            );
        });

        it("should revert for failed call execution if gasPrice == 0 and safeTxGas == 0", async () => {
            const { safe, reverter, signers } = await setupTests();
            const [user1] = signers;
            await expect(executeContractCallWithSigners(safe, reverter, "revert", [], [user1])).to.revertedWith("Shit happens");
        });

        it("should emit event for successful delegatecall execution", async () => {
            const { safe, storageSetter, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const storageSetterAddress = await storageSetter.getAddress();
            await expect(executeContractCallWithSigners(safe, storageSetter, "setStorage", ["0xbaddad"], [user1], true)).to.emit(
                safe,
                "ExecutionSuccess",
            );

            await expect(
                await hre.ethers.provider.getStorage(safeAddress, "0x4242424242424242424242424242424242424242424242424242424242424242"),
            ).to.be.eq("0x" + "baddad".padEnd(64, "0"));

            await expect(
                await hre.ethers.provider.getStorage(
                    storageSetterAddress,
                    "0x4242424242424242424242424242424242424242424242424242424242424242",
                ),
            ).to.be.eq("0x" + "".padEnd(64, "0"));
        });

        it("should emit event for failed delegatecall execution  if safeTxGas > 0", async () => {
            const { safe, reverter, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const txHash = calculateSafeTransactionHash(
                safeAddress,
                await buildContractCall(reverter, "revert", [], await safe.nonce(), true, { safeTxGas: 1 }),
                await chainId(),
            );
            await expect(executeContractCallWithSigners(safe, reverter, "revert", [], [user1], true, { safeTxGas: 1 }))
                .to.emit(safe, "ExecutionFailure")
                .withArgs(txHash, 0);
        });

        it("should emit event for failed delegatecall execution if gasPrice > 0", async () => {
            const { safe, reverter, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            await user1.sendTransaction({ to: safeAddress, value: 10000000 });
            await expect(executeContractCallWithSigners(safe, reverter, "revert", [], [user1], true, { gasPrice: 1 })).to.emit(
                safe,
                "ExecutionFailure",
            );
        });

        it("should emit event for failed delegatecall execution if gasPrice == 0 and safeTxGas == 0", async () => {
            const { safe, reverter, signers } = await setupTests();
            const [user1] = signers;
            await expect(executeContractCallWithSigners(safe, reverter, "revert", [], [user1], true)).to.revertedWith("Shit happens");
        });

        it("should revert on unknown operation", async () => {
            const { safe, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const tx = buildSafeTransaction({ to: safeAddress, nonce: await safe.nonce(), operation: 2 });
            await expect(executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)])).to.be.reverted;
        });

        it("should emit payment in success event", async () => {
            const { safe, signers } = await setupTests();
            const [user1, user2] = signers;
            const safeAddress = await safe.getAddress();
            const tx = buildSafeTransaction({
                to: user1.address,
                nonce: await safe.nonce(),
                operation: 0,
                gasPrice: 1,
                safeTxGas: 100000,
                refundReceiver: user2.address,
            });

            await user1.sendTransaction({ to: safeAddress, value: hre.ethers.parseEther("1") });
            const userBalance = await hre.ethers.provider.getBalance(user2.address);
            expect(await hre.ethers.provider.getBalance(safeAddress)).to.be.eq(hre.ethers.parseEther("1"));

            const executedTx = await executeTx(safe.connect(user1), tx, [await safeApproveHash(user1, safe, tx, true)]);
            await expect(executedTx).to.emit(safe, "ExecutionSuccess");

            const receipt = await hre.ethers.provider.getTransactionReceipt(executedTx!.hash);
            const receiptLogs = receipt?.logs ?? [];
            const logIndex = receiptLogs.length - 1;
            const successEvent = safe.interface.decodeEventLog(
                "ExecutionSuccess",
                receiptLogs[logIndex].data,
                receiptLogs[logIndex].topics,
            );
            expect(successEvent.txHash).to.be.eq(calculateSafeTransactionHash(safeAddress, tx, await chainId()));
            // Gas costs are around 3000, so even if we specified a safeTxGas from 100000 we should not use more
            expect(successEvent.payment).to.be.lte(5000n);
            expect(await hre.ethers.provider.getBalance(user2.address)).to.eq(userBalance + successEvent.payment);
        });

        it("should emit payment in failure event", async () => {
            const { safe, storageSetter, signers } = await setupTests();
            const [user1, user2] = signers;
            const safeAddress = await safe.getAddress();
            const storageSetterAddress = await storageSetter.getAddress();
            const data = storageSetter.interface.encodeFunctionData("setStorage", ["0xbaddad"]);
            const tx = buildSafeTransaction({
                to: storageSetterAddress,
                data,
                nonce: await safe.nonce(),
                operation: 0,
                gasPrice: 1,
                safeTxGas: 3000,
                refundReceiver: user2.address,
            });

            await user1.sendTransaction({ to: safeAddress, value: hre.ethers.parseEther("1") });
            const userBalance = await hre.ethers.provider.getBalance(user2.address);
            await expect(await hre.ethers.provider.getBalance(safeAddress)).to.eq(hre.ethers.parseEther("1"));

            const executedTx = await executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)]);
            await expect(executedTx).to.emit(safe, "ExecutionFailure");
            const receipt = await hre.ethers.provider.getTransactionReceipt(executedTx!.hash);
            const receiptLogs = receipt?.logs ?? [];
            const logIndex = receiptLogs.length - 1;
            const successEvent = safe.interface.decodeEventLog(
                "ExecutionFailure",
                receiptLogs[logIndex].data,
                receiptLogs[logIndex].topics,
            );
            expect(successEvent.txHash).to.be.eq(calculateSafeTransactionHash(safeAddress, tx, await chainId()));
            // FIXME: When running out of gas the gas used is slightly higher than the safeTxGas and the user has to overpay
            expect(successEvent.payment).to.be.lte(10000n);
            await expect(await hre.ethers.provider.getBalance(user2.address)).to.eq(userBalance + successEvent.payment);
        });

        it("should be possible to manually increase gas", async () => {
            const { safe, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const gasUserSource = `
            contract GasUser {

                uint256[] public data;

                constructor() payable {}

                function nested(uint256 level, uint256 count) external {
                    if (level == 0) {
                        for (uint256 i = 0; i < count; i++) {
                            data.push(i);
                        }
                        return;
                    }
                    this.nested(level - 1, count);
                }

                function useGas(uint256 count) public {
                    this.nested(6, count);
                    this.nested(8, count);
                }
            }`;
            const gasUser = await deployContractFromSource(user1, gasUserSource);
            const to = await gasUser.getAddress();
            const data = gasUser.interface.encodeFunctionData("useGas", [80]);
            const safeTxGas = 10000;
            const tx = buildSafeTransaction({ to, data, safeTxGas, nonce: await safe.nonce() });
            await expect(
                executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)], { gasLimit: 170000 }),
                "Safe transaction should fail with low gasLimit",
            ).to.emit(safe, "ExecutionFailure");

            await expect(
                executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)], { gasLimit: 6000000 }),
                "Safe transaction should succeed with high gasLimit",
            ).to.emit(safe, "ExecutionSuccess");

            // This should only work if the gasPrice is 0
            tx.gasPrice = 1;
            await user1.sendTransaction({ to: safeAddress, value: hre.ethers.parseEther("1") });
            await expect(
                executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)], { gasLimit: 6000000 }),
                "Safe transaction should fail with gasPrice 1 and high gasLimit",
            ).to.emit(safe, "ExecutionFailure");
        });

        it("should forward all the gas to the native token refund receiver", async () => {
            const { safe, nativeTokenReceiver, signers } = await setupTests();
            const [user1] = signers;
            const safeAddress = await safe.getAddress();
            const nativeTokenReceiverAddress = await nativeTokenReceiver.getAddress();

            const tx = buildSafeTransaction({
                to: user1.address,
                nonce: await safe.nonce(),
                operation: 0,
                gasPrice: 1,
                safeTxGas: 0,
                refundReceiver: nativeTokenReceiverAddress,
            });

            await user1.sendTransaction({ to: safeAddress, value: hre.ethers.parseEther("1") });
            await expect(await hre.ethers.provider.getBalance(safeAddress)).to.eq(hre.ethers.parseEther("1"));

            // await expect(await executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)], { gasLimit: 5500000 })).to.emit(
            //     nativeTokenReceiver,
            //     "BreadReceived",
            // );

            const executedTx = await executeTx(safe, tx, [await safeApproveHash(user1, safe, tx, true)], { gasLimit: 5500000 });
            const receipt = await hre.ethers.provider.getTransactionReceipt(executedTx.hash);
            console.log("gas used:", receipt?.gasUsed.toString());
            const receiptLogs = receipt?.logs ?? [];
            const parsedLogs = [];
            for (const log of receiptLogs) {
                try {
                    parsedLogs.push(nativeTokenReceiver.interface.decodeEventLog("BreadReceived", log.data, log.topics));
                } catch {
                    continue;
                }
            }

            expect(parsedLogs[0].forwardedGas).to.be.gte(400000n);
        });
    });

    describe("reentrancy", () => {
        const REENTRANCY_GUARD_STORAGE_SLOT = hre.ethers.keccak256(hre.ethers.toUtf8Bytes("safe.reentrancy_guard.status"));

        const setupReentrancyTests = async () => {
            const { safe, reverter, signers } = await setupTests();
            const mock = await getMock();
            const mockAddress = await mock.getAddress();
            const safeAddress = await safe.getAddress();
            const [user1] = signers;

            // A Safe transaction for the next nonce, signed by the owner, so that it can be executed by any caller.
            const buildInnerExecTransaction = async (nonce: bigint) => {
                const safeTx = buildSafeTransaction({ to: mockAddress, data: "0xbaddad42", nonce });
                const signatures = buildSignatureBytes([await safeSignTypedData(user1, safeAddress, safeTx)]);
                return {
                    safeTx,
                    data: safe.interface.encodeFunctionData("execTransaction", [
                        safeTx.to,
                        safeTx.value,
                        safeTx.data,
                        safeTx.operation,
                        safeTx.safeTxGas,
                        safeTx.baseGas,
                        safeTx.gasPrice,
                        safeTx.gasToken,
                        safeTx.refundReceiver,
                        signatures,
                    ]),
                };
            };

            return { safe, safeAddress, reverter, mock, mockAddress, signers, buildInnerExecTransaction };
        };

        const getReentrancyGuardStatus = async (safe: { getStorageAt: (offset: bigint, length: bigint) => Promise<string> }) => {
            const slot = await safe.getStorageAt(BigInt(REENTRANCY_GUARD_STORAGE_SLOT), 1n);
            return BigInt(slot);
        };

        it("should revert when reentered by the Safe transaction", async () => {
            const {
                safe,
                safeAddress,
                mock,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            const nonce = await safe.nonce();
            const inner = await buildInnerExecTransaction(nonce + 1n);

            const tx = buildSafeTransaction({ to: safeAddress, data: inner.data, nonce });
            await expect(executeTxWithSigners(safe, tx, [user1])).to.be.revertedWith("GS014");
            expect(await mock.invocationCount()).to.be.eq(0);
        });

        it("should revert when reentered through a delegatecall", async () => {
            const {
                safe,
                safeAddress,
                mock,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            const multiSend = await getMultiSend();
            const nonce = await safe.nonce();
            const inner = await buildInnerExecTransaction(nonce + 1n);

            const tx = await buildMultiSendSafeTx(multiSend, [{ to: safeAddress, value: 0, data: inner.data, operation: 0 }], nonce);
            await expect(executeTxWithSigners(safe, tx, [user1])).to.be.revertedWith("GS014");
            expect(await mock.invocationCount()).to.be.eq(0);
        });

        it("should revert when reentered by the transaction guard", async () => {
            const {
                safe,
                mock,
                mockAddress,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            const guardSource = `
            contract ReenteringGuard {
                bytes public reentry;

                function setReentry(bytes calldata data) external {
                    reentry = data;
                }

                function supportsInterface(bytes4) external pure returns (bool) {
                    return true;
                }

                function checkTransaction(address, uint256, bytes calldata, uint8, uint256, uint256, uint256, address, address, bytes calldata, address) external {}

                function checkAfterExecution(bytes32, bool) external {
                    if (reentry.length == 0) return;
                    (bool success, bytes memory returnData) = msg.sender.call(reentry);
                    if (!success) {
                        assembly {
                            revert(add(returnData, 0x20), mload(returnData))
                        }
                    }
                }
            }`;
            const guard = await deployContractFromSource(user1, guardSource);
            await executeContractCallWithSigners(safe, safe, "setGuard", [await guard.getAddress()], [user1]);

            const nonce = await safe.nonce();
            const inner = await buildInnerExecTransaction(nonce + 1n);
            await guard.setReentry(inner.data);

            const tx = buildSafeTransaction({ to: mockAddress, data: "0xbaddad", nonce });
            await expect(executeTxWithSigners(safe, tx, [user1])).to.be.revertedWith("GS014");
            expect(await mock.invocationCount()).to.be.eq(0);
        });

        const setupModule = async (safe: Awaited<ReturnType<typeof setupReentrancyTests>>["safe"], deployer: Signer) => {
            const moduleSource = `
            interface ISafe {
                function execTransactionFromModuleReturnData(address to, uint256 value, bytes calldata data, uint8 operation)
                    external
                    returns (bool success, bytes memory returnData);
            }

            contract TestModule {
                function exec(ISafe safe, address to, bytes calldata data) external {
                    (bool success, bytes memory returnData) = safe.execTransactionFromModuleReturnData(to, 0, data, 0);
                    if (!success) {
                        assembly {
                            revert(add(returnData, 0x20), mload(returnData))
                        }
                    }
                }
            }`;
            const module = await deployContractFromSource(deployer, moduleSource);
            const moduleAddress = await module.getAddress();
            await executeContractCallWithSigners(safe, safe, "enableModule", [moduleAddress], [deployer]);
            return { module, moduleAddress };
        };

        it("should revert when a Safe transaction executes a module transaction", async () => {
            const {
                safe,
                safeAddress,
                mock,
                mockAddress,
                signers: [user1],
            } = await setupReentrancyTests();
            const { module, moduleAddress } = await setupModule(safe, user1);

            const tx = buildSafeTransaction({
                to: moduleAddress,
                data: module.interface.encodeFunctionData("exec", [safeAddress, mockAddress, "0xbaddad42"]),
                nonce: await safe.nonce(),
            });
            await expect(executeTxWithSigners(safe, tx, [user1])).to.be.revertedWith("GS014");
            expect(await mock.invocationCount()).to.be.eq(0);
        });

        it("should revert when a module transaction reenters execTransaction", async () => {
            const {
                safe,
                safeAddress,
                mock,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            const { module } = await setupModule(safe, user1);
            const inner = await buildInnerExecTransaction(await safe.nonce());

            await expect(module.exec(safeAddress, safeAddress, inner.data)).to.be.revertedWith("GS014");
            expect(await mock.invocationCount()).to.be.eq(0);
        });

        it("should revert when a module transaction reenters a module transaction", async () => {
            const {
                safe,
                safeAddress,
                mock,
                mockAddress,
                signers: [user1],
            } = await setupReentrancyTests();
            const { module, moduleAddress } = await setupModule(safe, user1);
            const nested = module.interface.encodeFunctionData("exec", [safeAddress, mockAddress, "0xbaddad42"]);

            await expect(module.exec(safeAddress, moduleAddress, nested)).to.be.revertedWith("GS014");
            expect(await mock.invocationCount()).to.be.eq(0);
        });

        it("should allow executing module transactions one after the other", async () => {
            const {
                safe,
                safeAddress,
                mock,
                mockAddress,
                signers: [user1],
            } = await setupReentrancyTests();
            const { module } = await setupModule(safe, user1);

            for (let i = 0; i < 3; i++) {
                await module.exec(safeAddress, mockAddress, "0xbaddad42");
                expect(await getReentrancyGuardStatus(safe)).to.be.eq(1n);
            }
            expect(await mock.invocationCountForCalldata("0xbaddad42")).to.be.eq(3);
        });

        it("should allow executing transactions one after the other", async () => {
            const {
                safe,
                mock,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            const nonce = await safe.nonce();
            const safeTxs: SafeTransaction[] = [];
            for (let i = 0n; i < 3n; i++) {
                safeTxs.push((await buildInnerExecTransaction(nonce + i)).safeTx);
            }

            expect(await getReentrancyGuardStatus(safe)).to.be.eq(1n);
            for (const safeTx of safeTxs) {
                await expect(executeTxWithSigners(safe, safeTx, [user1])).to.emit(safe, "ExecutionSuccess");
                expect(await getReentrancyGuardStatus(safe)).to.be.eq(1n);
            }
            expect(await mock.invocationCount()).to.be.eq(3);
        });

        it("should allow executing transactions for a Safe with an uninitialized status", async () => {
            const {
                safe,
                safeAddress,
                mock,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            // Safes upgraded from older versions never ran `setup` with a reentrancy guard, so their status is zero.
            await hre.network.provider.send("hardhat_setStorageAt", [safeAddress, REENTRANCY_GUARD_STORAGE_SLOT, hre.ethers.ZeroHash]);
            expect(await getReentrancyGuardStatus(safe)).to.be.eq(0n);

            const { safeTx } = await buildInnerExecTransaction(await safe.nonce());
            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.emit(safe, "ExecutionSuccess");
            expect(await getReentrancyGuardStatus(safe)).to.be.eq(1n);
            expect(await mock.invocationCount()).to.be.eq(1);
        });

        it("should allow executing transactions after a failed transaction", async () => {
            const {
                safe,
                reverter,
                mock,
                signers: [user1],
                buildInnerExecTransaction,
            } = await setupReentrancyTests();
            const nonce = await safe.nonce();
            const failing = buildSafeTransaction({
                to: await reverter.getAddress(),
                data: reverter.interface.encodeFunctionData("revert"),
                safeTxGas: 100000,
                nonce,
            });
            await expect(executeTxWithSigners(safe, failing, [user1])).to.emit(safe, "ExecutionFailure");
            expect(await getReentrancyGuardStatus(safe)).to.be.eq(1n);

            const { safeTx } = await buildInnerExecTransaction(nonce + 1n);
            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.emit(safe, "ExecutionSuccess");
            expect(await mock.invocationCount()).to.be.eq(1);
        });
    });
});
