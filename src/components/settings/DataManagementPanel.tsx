import { useMemo, useState } from 'react';
import { Archive, Search, Users, FileText, RotateCcw } from 'lucide-react';
import { formatBRL, formatShortDate } from '../../lib/formatters';
import type { Customer, Rental } from '../../types/database';

interface DataManagementPanelProps {
  customers: Customer[];
  rentals: Rental[];
  onSetCustomerActive: (id: string, isActive: boolean) => Promise<void>;
}

export function DataManagementPanel({ customers, rentals, onSetCustomerActive }: DataManagementPanelProps) {
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<{ id: string; isActive: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const rentalsByCustomer = useMemo(() => {
    const map = new Map<string, Rental[]>();
    rentals.forEach((r) => map.set(r.customer_id, [...(map.get(r.customer_id) ?? []), r]));
    return map;
  }, [rentals]);
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const filteredCustomers = customers.filter((c) =>
    !query || [c.full_name, c.cpf_cnpj, c.phone].some((v) => v.toLocaleLowerCase('pt-BR').includes(query)),
  );
  const execute = async () => {
    if (!pending) return;
    const { id, isActive } = pending;
    setBusyId(id);
    setFeedback(null);
    try {
      await onSetCustomerActive(id, isActive);
      setFeedback({ kind: 'success', text: isActive
        ? 'Cliente reativado. Os contratos arquivados por esta ação também foram restaurados.'
        : 'Cliente inativado. Os contratos vinculados foram arquivados sem apagar documentos ou histórico.' });
      setPending(null);
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível atualizar o cadastro.' });
    } finally {
      setBusyId(null);
    }
  };
  const selected = pending ? customerMap.get(pending.id) : null;
  const archivedRentals = rentals.filter((r) => Boolean(r.archived_at));
  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <div className="flex items-center gap-2"><Archive className="h-5 w-5 text-slate-600" /><h2 className="font-display text-base font-semibold text-slate-900">Arquivo e inativação</h2></div>
        <p className="mt-1 text-xs text-slate-500">Área exclusiva do administrador. Inativar um cliente arquiva seus contratos vinculados, preservando registros, pagamentos e documentos. A ação pode ser revertida.</p>
      </div>
      <div className="relative max-w-lg">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar cliente, CPF ou telefone..." className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-[#2563eb]" />
      </div>
      {feedback && <div role="status" className={`rounded-lg border px-3 py-2 text-xs ${feedback.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{feedback.text}</div>}
      {pending && selected && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <p className="text-sm font-semibold text-amber-900">{pending.isActive ? 'Reativar cliente?' : 'Inativar cliente e arquivar contratos?'}</p>
        <p className="mt-1 text-xs text-amber-800">{selected.full_name}: {pending.isActive
          ? 'o cadastro voltará a ficar disponível para novas locações e os contratos arquivados por esta ação serão restaurados.'
          : `serão arquivados ${(rentalsByCustomer.get(selected.id) ?? []).filter((r) => !r.archived_at).length} contrato(s). Nenhum contrato, checklist, assinatura, foto ou comprovante será apagado.`}</p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setPending(null)} disabled={busyId !== null} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Cancelar</button>
          <button type="button" onClick={() => void execute()} disabled={busyId !== null} className="rounded-lg bg-[#2563eb] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busyId ? 'Processando...' : pending.isActive ? 'Confirmar reativação' : 'Confirmar inativação'}</button>
        </div>
      </div>}
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3"><Users className="h-4 w-4 text-slate-500" /><h3 className="text-sm font-semibold text-slate-800">Clientes</h3><span className="ml-auto text-xs text-slate-500">{filteredCustomers.length} registros</span></div>
        <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
          {filteredCustomers.length === 0 ? <p className="p-4 text-xs text-slate-500">Nenhum cliente encontrado.</p> : filteredCustomers.map((customer) => {
            const linked = rentalsByCustomer.get(customer.id) ?? [];
            const active = customer.is_active !== false;
            return <div key={customer.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800">{customer.full_name}</p>
                <p className="truncate text-xs text-slate-500">{customer.cpf_cnpj} · {linked.length} contrato(s) · {linked.filter((r) => Boolean(r.archived_at)).length} arquivado(s)</p>
              </div>
              <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{active ? 'Ativo' : 'Inativo'}</span>
              <button type="button" disabled={busyId !== null || Boolean(pending)} onClick={() => { setFeedback(null); setPending({ id: customer.id, isActive: !active }); }} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                {active ? <><Archive className="h-3.5 w-3.5" />Inativar</> : <><RotateCcw className="h-3.5 w-3.5" />Reativar</>}
              </button>
            </div>;
          })}
        </div>
      </div>
      <div className="rounded-xl border border-slate-200">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3"><FileText className="h-4 w-4 text-slate-500" /><h3 className="text-sm font-semibold text-slate-800">Contratos arquivados</h3></div>
        <div className="max-h-[320px] divide-y divide-slate-100 overflow-y-auto">
          {archivedRentals.length === 0 ? <p className="p-4 text-xs text-slate-500">Nenhum contrato arquivado.</p> : archivedRentals.map((r) => <div key={r.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-800">{customerMap.get(r.customer_id)?.full_name ?? 'Cliente'}</p><p className="truncate text-xs text-slate-500">{r.contract_number ?? r.id.slice(0, 8)} · {formatShortDate(r.start_date)} · {formatBRL(r.total_price)}</p></div>
            <span className="text-[10px] font-semibold text-slate-500">Arquivado</span>
          </div>)}
        </div>
      </div>
    </section>
  );
}
