import seo from '../data/seo.json';
const address = seo.brokerage.address;
export const officeAddress = `${address.streetAddress}, ${address.addressLocality}, ${address.addressRegion} ${address.postalCode}`;
