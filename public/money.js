export function parseUnpaidAmount(value) {
  const text=String(value??'').trim();
  if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(text))throw new Error('Enter a valid amount, with up to 2 decimal places.');
  const amount=Number(text);
  if(amount<=0||amount>99999999.99)throw new Error('Unpaid amount must be greater than ₹0.');
  return Math.round(amount*100)/100;
}
export function moneyLabel(value) {
  return new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(value);
}
