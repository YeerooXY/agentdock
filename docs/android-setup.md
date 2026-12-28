# Paddock on your phone

The Android app opens the consoles that run on your PC. You can read and answer them, start new ones, see projects, tasks and allowances, and get an alert when an agent needs you. The agents keep running on the PC. There is no iPhone app yet.

## Set up

1. Install Paddock on the PC and the app on the phone from the [releases page](https://github.com/YeerooXY/agentdock/releases). Use the same version on both. Most phones take the **arm64** file; Android 7 is the minimum.
2. Install [Tailscale](https://tailscale.com/download) on both and sign in to the **same account**. Turn it on.
3. On the PC, open **Settings → Devices → Connect a phone**. Choose the Tailscale address, which starts with 100, and press **Enable connection**.
4. On **Firewall**, press **Allow Paddock in Windows Firewall** if the page asks for it. Windows then asks for administrator approval.
5. On **Pair phone**, show the QR code and scan it with the app. You can also paste the code. It works once, for five minutes.
6. Compare the six digits on both screens. If they match, allow the phone on the PC.

Keep the PC awake with Paddock running. **Settings → General → Keep PC awake while agents work** does that during work; for longer waits, change the PC's own sleep setting. Closing the window is fine, quitting ends the connection.

The phone stays paired through restarts and updates. It must be paired again when you remove it, clear the app's data or set Paddock up from scratch.

**A paired phone can type into your consoles, with the same rights they have.** Pair only your own. **Remove** beside its name ends its access at once: on the PC under **Settings → Devices**, on any paired phone in **Settings** under the PC at the top. Use that when a phone is lost.

## Several PCs and phones

- **Add a PC:** on the phone, tap the PC at the top of **Settings**, then **Add computer**, then scan that PC's code. Switch between them in the same place. Each one keeps working while you look at another.
- **Rename:** the PC's name is on the first page of **Connect a phone**. The pencil beside **This phone** changes the phone's name.
- **Forget a PC:** its menu on the phone. While the phone is connected to that PC, this also ends the phone's access there. Otherwise remove the phone on that PC too.

## Alerts

After pairing, the app asks whether to turn alerts on. Later, use **Settings → Notifications → Stay connected**. The app then keeps one connection to the selected PC and shows a permanent notification with **Stop alerts**. Alerts come straight from your PC, without a cloud service.

Android can delay them to save battery. If alerts arrive late, exclude Paddock from battery saving in Android's settings.

## Why Tailscale

Tailscale is an encrypted private network between your own devices. The PC answers only there, so nobody on a shared Wi-Fi can reach it and your router needs no open port. It works at home and away. The phone also checks the PC's certificate, which it learned while pairing.

An older setup over Wi-Fi or a router port turns itself off and says so in the phone setup. Choose the Tailscale address there; your phone stays paired. Remove the old forwarding rule from your router.

## Update

On the phone, open **Settings → App update**. The app compares the download with the checksum in the release and then opens Android's installer. Do not uninstall the old version first, or you have to pair again.

## Your data

- Terminal text, project names, tasks and allowances travel directly between the PC and the phone. API keys never leave the PC.
- The phone keeps its pairing and unsent messages in Android's encrypted storage.
- A picture you attach loses its location data, is sent to the PC and stays in the project's `.agentdock/mobile-attachments` folder. Above 256 MB the oldest pictures of that project are deleted.
- **Check for updates** asks GitHub.
- The QR scanner is Google's ML Kit. It reads the code on the phone and [reports usage data to Google](https://developers.google.com/ml-kit/terms). Paste the code instead to avoid it.
- Tailscale has its own account and terms. Its free plan is for personal use.

## If it does not connect

| What you see | Try |
| --- | --- |
| No address on the PC | Sign in to Tailscale on the PC, then **Refresh addresses** |
| The phone finds no PC | Turn Tailscale on, on both devices, with the same account. Wake the PC and open Paddock |
| Still nothing | **Firewall** in the phone setup, then **Check again**. Update the rule if it asks for it |
| The PC's address changed | On the phone, open **Connection settings**, enter `https://<address>:47831` and save |

[Phone controls](mobile-controls.md) explains the console screen.
