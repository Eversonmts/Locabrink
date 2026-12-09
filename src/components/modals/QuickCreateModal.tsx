import { useState } from 'react';
import { X } from 'lucide-react';
import { getTodayLocalDateStr } from '../../lib/rentalScheduling';
import type { Customer, Rental, Toy } from '../../types/database';

export type QuickCreateKind = 'rental' | 'toy' | 'customer' | null;

interface QuickCreateModalProps {
  kind: QuickCreateKind;
  customers: Customer[];
  toys: Toy[];
  onClose: () => void;
  onCreateToy: (toy: Omit<Toy, 'id' | 'created_at'>) => void;
  onCreateCustomer: (customer: Omit<Customer, 'id' | 'created_at'>) => void;
  onCreateRental: (rental: Omit<Rental, 'id' | 'created_at'>) => void;
}

export function QuickCreateModal({
  kind,
  customers,
  toys,
  onClose,
  onCreateToy,
  onCreateCustomer,
  onCreateRental,
}: QuickCreateModalProps) {
  const [toyName, setToyName] = useState('');
  const [toyCategory, setToyCategory] = useState('Pula-Pula');
  const [toyWeekday, setToyWeekday] = useState('300');
  const [toyWeekend, setToyWeekend] = useState('420');
  const [toyDescription, setToyDescription] = useState('');

  const [custName, setCustName] = useState('');
  const [custDoc, setCustDoc] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');

  const [rentalCustomerId, setRentalCustomerId] = useState(
    customers[0]?.id ?? '',
  );
  const [rentalToyId, setRentalToyId] = useState(toys[0]?.id ?? '');
  const [rentalDate, setRentalDate] = useState(() => getTodayLocalDateStr());
  const [rentalTotal, setRentalTotal] = useState('450');

  if (!kind) return null;

  const title =
    kind === 'toy'
      ? 'Novo Brinquedo no Inventário'
      : kind === 'customer'
        ? 'Cadastrar Novo Cliente'
        : 'Nova Reserva';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === 'toy') {
      onCreateToy({
        name: toyName.trim(),
        category: toyCategory,
        description: toyDescription.trim() || null,
        price_weekday: Number(toyWeekday) || 0,
        price_weekend: Number(toyWeekend) || 0,
        default_duration_hours: 4,
        status: 'available',
        photos: [],
      });
    } else if (kind === 'customer') {
      onCreateCustomer({
        full_name: custName.trim(),
        cpf_cnpj: custDoc.trim(),
        phone: custPhone.trim(),
        email: custEmail.trim() || null,
        address: custAddress.trim() || null,
        event_address: custAddress.trim() || null,
        notes: null,
      });
    } else if (kind === 'rental') {
      if (!rentalCustomerId || !rentalToyId) return;
      onCreateRental({
        customer_id: rentalCustomerId,
        toy_ids: [rentalToyId],
        start_date: `${rentalDate}T13:00:00.000Z`,
        end_date: `${rentalDate}T19:00:00.000Z`,
        total_price: Number(rentalTotal) || 0,
        status: 'pending',
        payment_status: 'unpaid',
        signature_url: null,
      });
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-create-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2
            id="quick-create-title"
            className="font-display text-base font-semibold text-slate-900"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {kind === 'toy' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nome do Brinquedo
                </label>
                <input
                  type="text"
                  required
                  value={toyName}
                  onChange={(e) => setToyName(e.target.value)}
                  placeholder="Ex: Pula-Pula Dino Park 4x4m"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Categoria
                  </label>
                  <select
                    value={toyCategory}
                    onChange={(e) => setToyCategory(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2.5 text-sm focus:border-[#2563eb] focus:outline-none"
                  >
                    <option value="Pula-Pula">Pula-Pula</option>
                    <option value="Aquáticos">Aquáticos</option>
                    <option value="Esportivos">Esportivos</option>
                    <option value="Circuitos">Circuitos</option>
                    <option value="Cama Elástica">Cama Elástica</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Promocional (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    required
                    value={toyWeekday}
                    onChange={(e) => setToyWeekday(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Fim de Semana (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    required
                    value={toyWeekend}
                    onChange={(e) => setToyWeekend(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Descrição
                </label>
                <textarea
                  rows={2}
                  value={toyDescription}
                  onChange={(e) => setToyDescription(e.target.value)}
                  placeholder="Dimensões, capacidade de crianças e requisitos elétricos..."
                  className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </>
          )}

          {kind === 'customer' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nome Completo / Razão Social
                </label>
                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Ex: Mariana Oliveira Santos"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    CPF ou CNPJ
                  </label>
                  <input
                    type="text"
                    required
                    value={custDoc}
                    onChange={(e) => setCustDoc(e.target.value)}
                    placeholder="000.000.000-00"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    WhatsApp / Telefone
                  </label>
                  <input
                    type="text"
                    required
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  E-mail
                </label>
                <input
                  type="email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder="cliente@email.com"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Endereço do Evento
                </label>
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  placeholder="Rua, número, bairro e cidade"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </>
          )}

          {kind === 'rental' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Cliente Contratante
                </label>
                <select
                  value={rentalCustomerId}
                  onChange={(e) => setRentalCustomerId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Brinquedo Selecionado
                </label>
                <select
                  value={rentalToyId}
                  onChange={(e) => {
                    setRentalToyId(e.target.value);
                    const found = toys.find((t) => t.id === e.target.value);
                    if (found) setRentalTotal(String(found.price_weekend));
                  }}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                >
                  {toys.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Data do Evento
                  </label>
                  <input
                    type="date"
                    required
                    value={rentalDate}
                    onChange={(e) => setRentalDate(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Valor Total (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    required
                    value={rentalTotal}
                    onChange={(e) => setRentalTotal(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
            >
              Salvar Registro
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
