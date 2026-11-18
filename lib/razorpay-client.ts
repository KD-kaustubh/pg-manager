// Browser-side helper for Razorpay Checkout, shared by rent payments and booking tokens.

export type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayInstance = { open(): void; on(event: string, cb: (r: { error: { description: string } }) => void): void };

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Razorpay. Check your internet connection."));
    document.body.appendChild(s);
  });
}

export type CheckoutOrder = {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  pgName: string;
  prefill: { name: string; email: string; contact: string };
};

/**
 * Open Razorpay Checkout for an order. Resolves with the payment details when the
 * person pays, or null if they close the window. Rejects if the payment fails.
 */
export async function openCheckout(order: CheckoutOrder, description: string): Promise<RazorpayResponse | null> {
  await loadCheckout();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      order_id: order.orderId,
      name: order.pgName,
      description,
      prefill: order.prefill,
      theme: { color: "#4f46e5" },
      modal: { ondismiss: () => resolve(null) },
      handler: (r: RazorpayResponse) => resolve(r),
    });
    rzp.on("payment.failed", (r) => reject(new Error(r.error.description || "Payment failed")));
    rzp.open();
  });
}
