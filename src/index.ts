import 'dotenv/config';
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import bigInt from 'big-integer';
// @ts-ignore
import input from 'input';

// environment variables config
const apiId: number = parseInt(process.env.API_ID || '0', 10);
const apiHash: string = process.env.API_HASH || '';
const stringSession: StringSession = new StringSession(process.env.SESSION_STRING || '');

// purchase config
const TARGET_USERNAME: string = String(process.env.TARGET_USER);
const GIFT_ID: string = String(process.env.GIFT_ID);
const DRY_RUN: boolean = process.env.DRY_RUN !== 'false'; // defaults to true for safety

async function startClient(): Promise<TelegramClient> {
    console.log('[INFO] Initializing Telegram client...');

    const client = new TelegramClient(stringSession, apiId, apiHash, {
        connectionRetries: 5,
    });

    await client.start({
        phoneNumber: async () => await input.text('[AUTH] Enter phone number (+1234...): '),
        password: async () => await input.text('[AUTH] Enter 2FA password (if applicable): '),
        phoneCode: async () => await input.text('[AUTH] Enter the code from Telegram: '),
        onError: (err: Error) => console.error('[ERROR] Authentication failed:', err.message),
    });

    console.log('[INFO] Authorization successful!');

    // suggest saving the session string if it's a fresh login
    if (!process.env.SESSION_STRING) {
        console.log('[WARN] Save this session string to your .env file as SESSION_STRING to skip future logins:');
        console.log(client.session.save());
    }

    return client;
}

async function buyGift(client: TelegramClient, targetUsername: string, giftIdStr: string): Promise<void> {
    try {
        console.log(`[PROCESS] Resolving target user: ${targetUsername}`);
        const targetUser = await client.getInputEntity(targetUsername);

        console.log(`[PROCESS] Generating invoice for Gift ID: ${giftIdStr}`);
        const invoice = new Api.InputInvoiceStarGift({
            peer: targetUser,
            giftId: bigInt(giftIdStr),
            hideName: false
        });

        console.log('[PROCESS] Requesting payment form from Telegram API...');
        const paymentForm = await client.invoke(
            new Api.payments.GetPaymentForm({ invoice })
        );

        const priceAmount = paymentForm.invoice.prices[0].amount.toString();
        console.log(`[SUCCESS] Payment form retrieved! Price: ${priceAmount} Stars`);

        // safety check before actual execution
        if (DRY_RUN) {
            console.log('[WARN] DRY_RUN is enabled. Skipping actual payment execution.');
            return;
        }

        console.log('[PROCESS] Executing transaction (Paying with Telegram Stars)...');
        const paymentResult = await client.invoke(
            new Api.payments.SendStarsForm({
                formId: paymentForm.formId,
                invoice: invoice,
            })
        );
        console.log('[SUCCESS] Gift successfully purchased and sent!', paymentResult);

    } catch (error: any) {
        if (error.errorMessage === 'GIFT_ID_INVALID') {
            console.error('[ERROR] This Gift ID no longer exists or has been permanently removed.');
        } else if (error.errorMessage === 'BALANCE_TOO_LOW') {
            console.error('[ERROR] Insufficient Telegram Stars balance.');
        } else {
            console.error('[ERROR] Unhandled API Exception:', error.errorMessage || error.message || error);
        }
    }
}

// entry point
(async () => {
    if (!apiId || !apiHash) {
        console.error('[ERROR] Missing API_ID or API_HASH in environment variables.');
        process.exit(1);
    }

    if (!process.env.TARGET_USER || !process.env.GIFT_ID) {
        console.error('[ERROR] Missing TARGET_USER or GIFT_ID in environment variables.');
        process.exit(1);
    }

    const client = await startClient();
    await buyGift(client, TARGET_USERNAME, GIFT_ID);

    await client.disconnect();
    console.log('[INFO] Client disconnected gracefully.');
})();