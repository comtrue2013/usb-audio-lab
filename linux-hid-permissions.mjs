export const PERMISSION_GUIDE_VERSION='2026-11-19-linux-permissions-v1';
function usbId(value){if(!Number.isInteger(value)||value<0||value>65535)throw Error('請先指定有效的 VID 與 PID，或選取 USB 裝置。');return value.toString(16).padStart(4,'0')}
export function linuxHidSetup(vendorId,productId){
 const vid=usbId(vendorId),pid=usbId(productId),ruleFile=`/etc/udev/rules.d/70-comtrue-${vid}-${pid}-hid.rules`,filename=`comtrue-hid-${vid}-${pid}.sh`;
 const rule=`SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ATTRS{idVendor}=="${vid}", ATTRS{idProduct}=="${pid}", TAG+="uaccess"`;
 const body=`set -eu
if [ "$(uname -s)" != "Linux" ] || ! command -v udevadm >/dev/null 2>&1 || ! command -v loginctl >/dev/null 2>&1; then
  echo 'This setup requires a Linux desktop with systemd/udev/logind.' >&2
  exit 1
fi
# Grant the active local desktop user access to this VID/PID only.
sudo install -D -m 0644 /dev/stdin '${ruleFile}' <<'COMTRUE_HID_RULE'
${rule}
COMTRUE_HID_RULE
sudo udevadm control --reload-rules
echo 'Rule installed. Unplug/replug the USB device, then retry in the browser.'`;
 return {vid,pid,ruleFile,filename,rule,script:`#!/usr/bin/env bash\n${body}\n`,commands:`bash <<'COMTRUE_HID_SETUP'\n${body}\nCOMTRUE_HID_SETUP`};
}
export function isLinuxPlatform(nav={}){const platform=nav.userAgentData?.platform||nav.platform||nav.userAgent||'';return /linux/i.test(platform)&&!/android/i.test(nav.userAgentData?.platform||nav.userAgent||'')}
export function shouldOfferLinuxGuide(error,nav={}){return isLinuxPlatform(nav)&&['NotAllowedError','SecurityError','NetworkError'].includes(error?.name)}
