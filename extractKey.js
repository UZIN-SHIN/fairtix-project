const fs = require('fs');
const { ethers } = require('ethers');

const KEYSTORE = "/home/uzin/my_private_net/data/keystore/UTC--2026-05-18T16-07-07.347192508Z--8644fa81a9c29ba456ec9599932e5649b9e06342";
const PASSWORD = "zxcvbnm";

const json = fs.readFileSync(KEYSTORE, 'utf8');
ethers.Wallet.fromEncryptedJson(json, PASSWORD).then(wallet => {
  console.log("==========================================");
  console.log("주소:", wallet.address);
  console.log("개인키:", wallet.privateKey);
  console.log("==========================================");
}).catch(err => {
  console.error("실패:", err.message);
});
