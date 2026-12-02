// The chooser runs in the button's activation, before closing the old handle.
export async function chooseControlDevice(hid,filter,eligible){
 // PID/usage fields describe the selected device; they must never narrow discovery.
 const vendorFilter={vendorId:filter.vendorId};
 const devices=await hid.requestDevice({filters:[vendorFilter]});
 return {cancelled:!devices.length,matches:eligible(devices,vendorFilter)};
}
export async function replaceControlChannel(previous,device,createChannel){
 try{await previous?.close()}catch{/* Re-enumerated Windows HID handles may already be invalid. */}
 const next=createChannel(device);try{await next.open();return next}catch(e){try{await next.close()}catch{}throw e}
}
export const canSelectUsbDevice=busy=>!busy;
