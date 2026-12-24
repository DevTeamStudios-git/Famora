/** Firebase without a phone: tests set the address and announce a new one. */
export const getMessaging = jest.fn(() => ({}));
export const getToken = jest.fn(async () => 'phone-address-0123456789');
export const onTokenRefresh = jest.fn((_messaging: object, _listener: (token: string) => void) => () => {});
