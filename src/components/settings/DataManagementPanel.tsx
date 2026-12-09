import { useMemo, useState } from 'react';
import { AlertTriangle, Search, Trash2, Users, FileText } from 'lucide-react';
import { formatBRL, formatShortDate } from '../../lib/formatters';
import type { Customer, Rental } from '../../types/database';

interface DataManagementPanelProps {
  customers: Customer[];
  rentals: Rental[];
  onDeleteCustomer: (id: string) => Promise<void>;
  onDeleteContract: (id: string) => Promise<void>;
}

export function DataManagementPanel({ customers, rentals, onDeleteCustomer, onDeleteContract }: DataManagementPanelProps) {
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<{ type: 'customer' | 'contract'; id: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const customerMap = useMemo(() => new Map(customers.map((customer) => [customer.id, customer])), [customers]);
  const rentalsByCustomer = useMemo(() => {
    const counts = new Map<string, number>();
    rentals.forEach((rental) => counts.set(rental.customer_id, (counts.get(rental.customer_id) ?? 0) + 1));
    return counts;
  }, [rentals]);
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const filteredCustomers = customers.filter((customer) => !query || customer.full_name.toLocaleLowerCase('pt-BR').includes(query) || customer.cpf_cnpj.includes(query) || customer.phone.includes(query));
  const filteredRentals = rentals.filter((rental) => {
    const customer = customerMap.get(rental.customer_id);
    const label = [customer?.full_name, rental.contract_number, rental.id].filter(Boolean).join(' ').toLocaleLowerCase('pt-BR');
    return !query || label.includes(query);
  });
  const executeDelete = async () => {
    if (!pending) return;
    const { type, id } = pending;
    setBusyId(id);
    setFeedback(null);
    try {
      if (type === 'customer') await onDeleteCustomer(id);
      else await onDeleteContract(id);
      setFeedback({ kind: 'success', text: type === 'customer' ? 'Cadastro do cliente excluído.' : 'Contrato excluído.' });
      setPending(null);
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível concluir a exclusão.' });
    } finally {
      setBusyId(null);
    }
  };
  const confirmText = pending?.type === 'customer'
    ? 'Confirma a exclusão permanente deste cliente? Só será permitida se não houver contratos vinculados.'
    : 'Confirma a exclusão permanente deste contrato? Checklists, assinaturas e registros de entrega vinculados também poderão ser removidos.';

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <div className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-amber-600" /><h2 className="font-display text-base font-semibold text-slate-900">Gerenciamento de dados</h2></div>
        <p className="mt-1 text-xs text-slate-500">Área exclusiva do administrador. A exclusão é permanente e exige confirmação.</p>
      </div>
      <div className="relative max-w-lg">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar cliente, CPF, telefone ou contrato..." className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-[#2563eb]" />
      </div>
      {feedback && <div role="status" className={`rounded-lg border px-3 py-2 text-xs ${feedback.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{feedback.text}</div>}
      {pending && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <p className="text-sm font-semibold text-amber-900">Confirmar exclusão</p><p className="mt-1 text-xs text-amber-800">{confirmText}</p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setPending(null)} disabled={busyId !== null} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Cancelar</button>
          <button type="button" onClick={() => void executeDelete()} disabled={busyId !== null} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busyId ? 'Excluindo...' : 'Confirmar exclusão'}</button>
        </div>
      </div>}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3"><Users className="h-4 w-4 text-slate-500" /><h3 className="text-sm font-semibold text-slate-800">Clientes</h3><span className="ml-auto text-xs text-slate-500">{filteredCustomers.length} registros</span></div>
          <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
            {filteredCustomers.length === 0 ? <p className="p-4 text-xs text-slate-500">Nenhum cliente encontrado.</p> : filteredCustomers.map((customer) => {
              const linkedCount = rentalsByCustomer.get(customer.id) ?? 0;
              const isPending = pending?.type === 'customer' && pending.id === customer.id;
              return <div key={customer.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-800">{customer.full_name}</p><p className="truncate text-xs text-slate-500">{customer.cpf_cnpj} · {linkedCount} contrato(s)</p></div>
                <button type="button" disabled={linkedCount > 0 || busyId !== null || Boolean(pending)} onClick={() => { setFeedback(null); setPending({ type: 'customer', id: customer.id }); }} title={linkedCount > 0 ? 'Não é possível excluir: há contratos vinculados.' : 'Excluir cliente'} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />{isPending ? 'Selecionado' : 'Excluir'}</button>
              </div>;
            })}
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3"><FileText className="h-4 w-4 text-slate-500" /><h3 className="text-sm font-semibold text-slate-800">Contratos</h3><span className="ml-auto text-xs text-slate-500">{filteredRentals.length} registros</span></div>
          <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
            {filteredRentals.length === 0 ? <p className="p-4 text-xs text-slate-500">Nenhum contrato encontrado.</p> : filteredRentals.map((rental) => {
              const customer = customerMap.get(rental.customer_id);
              const isPending = pending?.type === 'contract' && pending.id === rental.id;
              return <div key={rental.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-800">{customer?.full_name ?? 'Cliente não localizado'}</p><p className="truncate text-xs text-slate-500">{rental.contract_number ? `Contrato ${rental.contract_number}` : `Contrato ${rental.id.slice(0, 8)}`} · {formatShortDate(rental.start_date)} · {formatBRL(rental.total_price)}</p></div>
                <button type="button" disabled={busyId !== null || Boolean(pending)} onClick={() => { setFeedback(null); setPending({ type: 'contract', id: rental.id }); }} title="Excluir contrato" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />{isPending ? 'Selecionado' : 'Excluir'}</button>
              </div>;
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
