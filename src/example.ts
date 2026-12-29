import type { ProviderSession } from '@tensorpass/aiconnect'
import type { Catalog } from './catalog.ts'

// Synthetic checkout copy. The six differences are intentional.
export const english: Catalog = {
  delivery: {
    estimate: 'Your order arrives on {date}',
    address: 'Delivery address',
    instructions: 'Add a note for the driver',
    track: 'Track your order',
  },
  cart: {
    title: 'Your cart',
    subtotal: 'Subtotal',
    discount: 'You saved {{amount}}',
    empty: 'Your cart is empty',
  },
  checkout: {
    pay: 'Pay {total}',
    contact: 'Contact details',
    continue: 'Continue to payment',
    confirm: 'Place order',
  },
  order: {
    reference: 'Order number %1$s',
    greeting: 'Thank you, {name}!',
    details: 'View details',
    cancel: 'Cancel order',
  },
}

export const arabic: Catalog = {
  delivery: {
    estimate: 'سيصل طلبك يوم',
    address: 'عنوان التوصيل',
    track: 'تتبّع طلبك',
  },
  cart: {
    title: 'سلة التسوق',
    subtotal: 'المجموع الفرعي',
    discount: 'وفّرت {{value}}',
    empty: 'سلة التسوق فارغة',
  },
  checkout: {
    pay: 'ادفع {total}',
    contact: 'بيانات التواصل',
    continue: 'Continue to payment',
    confirm: 'تأكيد الطلب',
  },
  order: {
    reference: 'رقم الطلب %1$s',
    greeting: 'شكرًا لك!',
    details: '',
    cancel: 'إلغاء الطلب',
  },
}

// Examples are prewritten, never presented as output from an AI account.
export const examples = new Map([
  ['delivery.estimate', 'سيصل طلبك يوم {date}'],
  ['delivery.instructions', 'أضف ملاحظة للسائق'],
  ['cart.discount', 'وفّرت {{amount}}'],
  ['checkout.continue', 'المتابعة إلى الدفع'],
  ['order.greeting', 'شكرًا لك يا {name}!'],
  ['order.details', 'عرض التفاصيل'],
])

// An offline replay of the two steps in AI Connect. Only available for
// bundled sample rows. No mocked window globals, account or network traffic.
export function exampleSession(translation: string): ProviderSession {
  return {
    providerId: 'local-example',
    model: 'sample',
    async chat({ messages, signal }) {
      signal?.throwIfAborted()
      const result = messages.findLast(message => message.role === 'tool')
      if (!result) {
        return {
          model: 'sample', finishReason: 'toolCalls',
          message: {
            role: 'assistant', content: '',
            toolCalls: [{ id: 'sample-check', name: 'check_translation', arguments: { translation } }],
          },
        }
      }
      // AI Connect appends a final-step instruction after the tool output.
      if (typeof result.content !== 'string' || JSON.parse(result.content.split('\n', 1)[0]).valid !== true) {
        throw new Error('Invalid sample')
      }
      return {
        model: 'sample', finishReason: 'stop',
        message: { role: 'assistant', content: JSON.stringify({ translation }) },
      }
    },
  }
}
