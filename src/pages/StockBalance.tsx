"use client";

import React, { useState, useEffect, useMemo } from 'react';
import Layout from '@/components/Layout';
import { api } from '@/services/api';
import { Product, Order, SendAmountEntry, ProductStockEntry, ProductStockTransfer } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { showSuccess } from '@/utils/toast';
import { getTodayISO } from '@/utils/date';
import { Package, MapPin, TrendingUp, DollarSign, Send, History, Edit, Trash2, Calendar } from 'lucide-react';
import { cn } from '@/lib/utils';
import { calculateDailyProductStockStatement } from '@/utils/stock-statement';

const StockBalance = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [sendAmounts, setSendAmounts] = useState<SendAmountEntry[]>([]);
  const [stockEntries, setStockEntries] = useState<ProductStockEntry[]>([]);
  const [stockTransfers, setStockTransfers] = useState<ProductStockTransfer[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<SendAmountEntry | null>(null);
  const [showEntryDialog, setShowEntryDialog] = useState(false);
  const [stockHistoryOpen, setStockHistoryOpen] = useState(false);
  const [stockHistoryDate, setStockHistoryDate] = useState(getTodayISO());
  const [selectedProduct, setSelectedProduct] = useState<string | null>(null);
  const [stockReportStartDate, setStockReportStartDate] = useState(getTodayISO());
  const [stockReportEndDate, setStockReportEndDate] = useState(getTodayISO());
  const [stockReportOpen, setStockReportOpen] = useState(false);
  
  const [sendAmount, setSendAmount] = useState<number | string>('');
  const [sendLocation, setSendLocation] = useState<'dhaka' | 'chittagong'>('chittagong');
  const [sendNote, setSendNote] = useState('');
  const [sendDate, setSendDate] = useState(getTodayISO());

  useEffect(() => {
    const loadData = async () => {
      const p = await api.getProducts();
      const o = await api.getOrders();
      const s = await api.getSendAmounts();
      const se = await api.getProductStockEntries();
      const st = await api.getProductStockTransfers();
      setProducts(Array.isArray(p) ? p : []);
      setOrders(Array.isArray(o) ? o : []);
      setSendAmounts(Array.isArray(s) ? s : []);
      setStockEntries(Array.isArray(se) ? se : []);
      setStockTransfers(Array.isArray(st) ? st : []);
      const baselineDates = (Array.isArray(p) ? p : [])
        .filter(product => product.status !== 'inactive' && product.stockBaseline?.date)
        .map(product => product.stockBaseline?.date)
        .filter((date): date is string => !!date)
        .sort();
      const latestBaselineDate = baselineDates[baselineDates.length - 1];
      const statementDate = latestBaselineDate && latestBaselineDate > getTodayISO()
        ? latestBaselineDate
        : getTodayISO();
      setStockHistoryDate(statementDate);
      setStockReportStartDate(statementDate);
      setStockReportEndDate(statementDate);
    };
    loadData();
  }, []);

  const balanceData = useMemo(() => {
    let dhakaValue = 0;
    let ctgValue = 0;
    let dhakaSold = 0;
    let ctgSold = 0;

    const safeProducts = Array.isArray(products) ? products : [];
    const safeOrders = Array.isArray(orders) ? orders : [];
    const safeSendAmounts = Array.isArray(sendAmounts) ? sendAmounts : [];

    safeProducts.forEach(p => {
      const lowestPrice = (Array.isArray(p.slabs) && p.slabs.length > 0) 
        ? Math.min(...p.slabs.map(s => Number(s.price || 0))) 
        : Number(p.retailPrice || 0);
      dhakaValue += Number(p.dhaka || 0) * lowestPrice;
      ctgValue += Number(p.chittagong || 0) * lowestPrice;
    });

    safeOrders.filter(o => !o.isQuote).forEach(o => {
      if (Array.isArray(o.items)) {
        o.items.forEach(item => {
          if (item.location === 'dhaka') dhakaSold += Number(item.total || 0);
          else ctgSold += Number(item.total || 0);
        });
      }
    });

    const dhakaSent = safeSendAmounts.filter(s => s && s.location === 'dhaka').reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    const ctgSent = safeSendAmounts.filter(s => s && s.location === 'chittagong').reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    return {
      dhaka: { value: dhakaValue, sold: dhakaSold, sent: dhakaSent, due: dhakaSold - dhakaSent },
      ctg: { value: ctgValue, sold: ctgSold, sent: ctgSent, due: ctgSold - ctgSent }
    };
  }, [products, orders, sendAmounts]);

  const handleSendAmount = async () => {
    if (!sendAmount) return;
    const entry = {
      id: editingEntry?.id || `SEND-${Date.now()}`,
      date: sendDate,
      location: sendLocation,
      amount: Number(sendAmount),
      note: sendNote
    };
    await api.saveSendAmount(entry);
    setSendAmounts(await api.getSendAmounts());
    setSendAmount('');
    setSendNote('');
    setSendDate(getTodayISO());
    setEditingEntry(null);
    setShowEntryDialog(false);
    showSuccess(editingEntry ? "Entry updated" : "Send amount recorded");
  };

  const handleEditEntry = (entry: SendAmountEntry) => {
    setEditingEntry(entry);
    setSendAmount(entry.amount);
    setSendLocation(entry.location);
    setSendNote(entry.note || '');
    setSendDate(entry.date);
    setShowEntryDialog(true);
    setHistoryOpen(false);
  };

  const handleDeleteEntry = async (id: string) => {
    if (!confirm('Delete this record?')) return;
    await api.deleteSendAmount(id);
    setSendAmounts(await api.getSendAmounts());
    showSuccess("Entry deleted");
  };

  const calculateStockForDate = (productId: string, date: string) => {
    const row = calculateDailyProductStockStatement(
      products,
      stockEntries,
      stockTransfers,
      orders,
      date,
      date
    ).find(item => item.product.id === productId);
    if (!row) return null;
    return {
      product: row.product,
      dhaka: {
        opening: row.openingStock.dhaka,
        added: row.added.dhaka + row.transferredIn.dhaka,
        removed: row.sold.dhaka + row.transferredOut.dhaka,
        closing: row.closingStock.dhaka
      },
      ctg: {
        opening: row.openingStock.chittagong,
        added: row.added.chittagong + row.transferredIn.chittagong,
        removed: row.sold.chittagong + row.transferredOut.chittagong,
        closing: row.closingStock.chittagong
      }
    };
  };

  const stockReportRows = useMemo(
    () => calculateDailyProductStockStatement(
      products,
      stockEntries,
      stockTransfers,
      orders,
      stockReportStartDate,
      stockReportEndDate
    ),
    [products, stockEntries, stockTransfers, orders, stockReportStartDate, stockReportEndDate]
  );

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold text-slate-800">Warehouse Inventory & Accounts</h1>
          <Dialog open={showEntryDialog} onOpenChange={setShowEntryDialog}>
            <DialogTrigger asChild>
              <Button className="bg-slate-900" onClick={() => { setEditingEntry(null); setSendAmount(''); setSendNote(''); setSendDate(getTodayISO()); }}><Send className="w-4 h-4 mr-2" /> Record Send to Main</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>{editingEntry ? 'Edit Send Record' : 'Send Amount to Main Office'}</DialogTitle></DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label>Date</Label>
                  <Input type="date" value={sendDate} onChange={e => setSendDate(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Location</Label>
                  <Select value={sendLocation} onValueChange={(v: any) => setSendLocation(v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dhaka">Dhaka Warehouse</SelectItem>
                      <SelectItem value="chittagong">Chittagong Warehouse</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Amount</Label>
                  <Input type="number" value={sendAmount} onChange={e => setSendAmount(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Note</Label>
                  <Input value={sendNote} onChange={e => setSendNote(e.target.value)} placeholder="e.g. Bank deposit ref..." />
                </div>
                <Button className="w-full bg-slate-900" onClick={handleSendAmount}>{editingEntry ? 'Update Entry' : 'Save Entry'}</Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {['dhaka', 'chittagong'].map((loc) => {
            const data = loc === 'dhaka' ? balanceData.dhaka : balanceData.ctg;
            return (
              <Card key={loc} className={cn("border-none shadow-lg overflow-hidden relative group", loc === 'dhaka' ? "bg-white" : "bg-white")}>
                <div className={cn("absolute top-0 left-0 w-1.5 h-full", loc === 'dhaka' ? "bg-blue-600" : "bg-orange-600")} />
                <CardHeader className="pb-4 border-b border-slate-50 bg-slate-50/30">
                  <CardTitle className={cn("flex items-center text-xs font-black uppercase tracking-widest", loc === 'dhaka' ? "text-blue-600" : "text-orange-600")}>
                    <MapPin className="w-4 h-4 mr-2" /> {loc} Warehouse Balance
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-x-8 gap-y-6 pt-6">
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Total Stock Value</p>
                    <p className="text-2xl font-black text-slate-900">{data.value.toLocaleString()}</p>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Total Sold</p>
                    <p className="text-2xl font-black text-emerald-600">{data.sold.toLocaleString()}</p>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Sent to Main</p>
                    <p className="text-2xl font-black text-blue-600">{data.sent.toLocaleString()}</p>
                  </div>
                  <div className="space-y-1.5 p-3 rounded-2xl bg-red-50/50 border border-red-100/50">
                    <p className="text-[10px] font-black uppercase text-red-400 tracking-wider">Due to Main</p>
                    <p className="text-2xl font-black text-red-600">{data.due.toLocaleString()}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 border-none shadow-sm overflow-hidden flex flex-col">
            <CardHeader className="bg-slate-50/50 border-b flex items-center justify-between py-4 px-6">
              <CardTitle className="text-xs font-black uppercase tracking-widest text-slate-500">Product Wise Inventory</CardTitle>
              <Button variant="outline" className="h-9 text-xs font-bold rounded-xl" onClick={() => setInventoryOpen(true)}>Full Report</Button>
            </CardHeader>
            <CardContent className="p-0 flex-1 overflow-hidden">
              <div className="max-h-[60vh] overflow-auto scrollbar-thin">
              <Table>
                <TableHeader className="sticky top-0 bg-white z-10 shadow-sm">
                  <TableRow className="border-none hover:bg-transparent">
                    <TableHead className="text-[10px] font-black uppercase py-4 px-6">Product Details</TableHead>
                    <TableHead className="text-[10px] font-black uppercase py-4 px-6">Dhaka</TableHead>
                    <TableHead className="text-[10px] font-black uppercase py-4 px-6">CTG</TableHead>
                    <TableHead className="text-[10px] font-black uppercase py-4 px-6">Total Qty</TableHead>
                    <TableHead className="text-right text-[10px] font-black uppercase py-4 px-6">Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(Array.isArray(products) ? products : []).map((p) => {
                    const lowestPrice = (Array.isArray(p.slabs) && p.slabs.length > 0) ? Math.min(...p.slabs.map(s => s.price)) : p.retailPrice;
                    const totalQty = (p.dhaka || 0) + (p.chittagong || 0);
                    return (
                      <TableRow key={p.id} className="hover:bg-slate-50/50 transition-colors border-slate-50">
                        <TableCell className="py-4 px-6">
                          <div className="font-black text-slate-900 text-sm">{p.name}</div>
                          <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">{p.version}</div>
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <span className="text-blue-600 font-black text-sm">{p.dhaka}</span>
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <span className="text-orange-600 font-black text-sm">{p.chittagong}</span>
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <div className="bg-slate-100 w-fit px-3 py-1 rounded-lg font-black text-sm">{totalQty}</div>
                        </TableCell>
                        <TableCell className="text-right py-4 px-6 font-black text-slate-900">
                          {(totalQty * lowestPrice).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader className="bg-slate-50/50 border-b">
              <CardTitle className="flex items-center text-sm font-bold uppercase tracking-wider text-slate-500">
                <History className="w-4 h-4 mr-2" /> Reports & History
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              <Button variant="outline" className="w-full h-11" onClick={() => setHistoryOpen(true)}>
                View Send History
              </Button>
              <Button variant="outline" className="w-full h-11" onClick={() => setStockHistoryOpen(true)}>
                <Calendar className="w-4 h-4 mr-2" /> Stock History per Date
              </Button>
              <Button variant="outline" className="w-full h-11" onClick={() => setStockReportOpen(true)}>
                <TrendingUp className="w-4 h-4 mr-2" /> Stock Report (Date Range)
              </Button>
              <p className="text-[10px] text-slate-500 mt-3 uppercase font-bold">
                {sendAmounts.length} send records, {stockEntries.length} stock entries
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={inventoryOpen} onOpenChange={setInventoryOpen}>
        <DialogContent className="max-w-6xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="w-4 h-4" /> Product Wise Inventory
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[70vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/30">
                  <TableHead className="text-xs font-bold uppercase">Product</TableHead>
                  <TableHead className="text-xs font-bold uppercase">Dhaka</TableHead>
                  <TableHead className="text-xs font-bold uppercase">CTG</TableHead>
                  <TableHead className="text-xs font-bold uppercase">Total</TableHead>
                  <TableHead className="text-right text-xs font-bold uppercase">Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(Array.isArray(products) ? products : []).map((p) => {
                  const lowestPrice = (Array.isArray(p.slabs) && p.slabs.length > 0) ? Math.min(...p.slabs.map(s => s.price)) : p.retailPrice;
                  const totalQty = (p.dhaka || 0) + (p.chittagong || 0);
                  return (
                    <TableRow key={p.id} className="hover:bg-slate-50/50 transition-colors">
                      <TableCell>
                        <div className="font-bold text-slate-900">{p.name}</div>
                        <div className="text-[10px] text-slate-400">{p.version}</div>
                      </TableCell>
                      <TableCell className="text-blue-600 font-medium">{p.dhaka}</TableCell>
                      <TableCell className="text-orange-600 font-medium">{p.chittagong}</TableCell>
                      <TableCell className="font-black">{totalQty}</TableCell>
                      <TableCell className="text-right font-bold">{(totalQty * lowestPrice).toLocaleString()}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="w-4 h-4" /> Send History
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/30">
                  <TableHead className="text-xs font-bold uppercase">Date</TableHead>
                  <TableHead className="text-xs font-bold uppercase">Loc</TableHead>
                  <TableHead className="text-right text-xs font-bold uppercase">Amount</TableHead>
                  <TableHead className="text-right text-xs font-bold uppercase">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sendAmounts.slice().reverse().slice(0, 50).map((s) => (
                  <TableRow key={s.id} className="hover:bg-slate-50/50 transition-colors">
                    <TableCell className="text-[10px] text-slate-500">{s.date}</TableCell>
                    <TableCell className="capitalize text-[10px] font-bold">{s.location.charAt(0)}</TableCell>
                    <TableCell className="text-right font-bold text-blue-600">{s.amount.toLocaleString()}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleEditEntry(s)}><Edit className="w-3 h-3" /></Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-red-400" onClick={() => handleDeleteEntry(s.id)}><Trash2 className="w-3 h-3" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={stockHistoryOpen} onOpenChange={setStockHistoryOpen}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calendar className="w-4 h-4" /> Stock History per Date
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Select Date</Label>
                <Input type="date" value={stockHistoryDate} onChange={e => setStockHistoryDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Select Product</Label>
                <Select value={selectedProduct || ''} onValueChange={setSelectedProduct}>
                  <SelectTrigger><SelectValue placeholder="Choose a product" /></SelectTrigger>
                  <SelectContent>
                    {products.filter(p => p.status !== 'inactive').map(p => (
                      <SelectItem key={p.id} value={p.id}>{p.name} ({p.version})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {selectedProduct && calculateStockForDate(selectedProduct, stockHistoryDate) && (
              <div className="space-y-4">
                <Card className="border-none shadow-sm">
                  <CardHeader className="bg-slate-50/50 border-b">
                    <CardTitle className="text-sm font-bold">
                      {calculateStockForDate(selectedProduct, stockHistoryDate)?.product.name} ({calculateStockForDate(selectedProduct, stockHistoryDate)?.product.version}) - {stockHistoryDate}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-6">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/30">
                          <TableHead className="text-xs font-bold uppercase">Location</TableHead>
                          <TableHead className="text-xs font-bold uppercase text-center">Opening Stock</TableHead>
                          <TableHead className="text-xs font-bold uppercase text-center">Stock Added</TableHead>
                          <TableHead className="text-xs font-bold uppercase text-center">Stock Removed</TableHead>
                          <TableHead className="text-xs font-bold uppercase text-center">Closing Stock</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        <TableRow>
                          <TableCell className="font-bold">Dhaka</TableCell>
                          <TableCell className="text-center">
                            {calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.opening}
                          </TableCell>
                          <TableCell className="text-center text-green-600">
                            +{calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.added}
                          </TableCell>
                          <TableCell className="text-center text-red-600">
                            -{calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.removed}
                          </TableCell>
                          <TableCell className="text-center font-bold">
                            {calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.closing}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="font-bold">Chittagong</TableCell>
                          <TableCell className="text-center">
                            {calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.opening}
                          </TableCell>
                          <TableCell className="text-center text-green-600">
                            +{calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.added}
                          </TableCell>
                          <TableCell className="text-center text-red-600">
                            -{calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.removed}
                          </TableCell>
                          <TableCell className="text-center font-bold">
                            {calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.closing}
                          </TableCell>
                        </TableRow>
                        <TableRow className="bg-slate-50">
                          <TableCell className="font-bold">Total</TableCell>
                          <TableCell className="text-center font-bold">
                            {(calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.opening ?? 0) + (calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.opening ?? 0)}
                          </TableCell>
                          <TableCell className="text-center font-bold text-green-600">
                            +{(calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.added ?? 0) + (calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.added ?? 0)}
                          </TableCell>
                          <TableCell className="text-center font-bold text-red-600">
                            -{(calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.removed ?? 0) + (calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.removed ?? 0)}
                          </TableCell>
                          <TableCell className="text-center font-bold">
                            {(calculateStockForDate(selectedProduct, stockHistoryDate)?.dhaka.closing ?? 0) + (calculateStockForDate(selectedProduct, stockHistoryDate)?.ctg.closing ?? 0)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={stockReportOpen} onOpenChange={setStockReportOpen}>
        <DialogContent className="max-w-7xl max-h-[90vh] overflow-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4" /> Stock Report - Date Range
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-6 py-4">
            <p className="text-sm text-amber-700">
              Historical stock before each product's cutover date is unavailable. The statement starts from its saved opening balance.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Start Date</Label>
                <Input type="date" value={stockReportStartDate} onChange={e => setStockReportStartDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>End Date</Label>
                <Input type="date" value={stockReportEndDate} onChange={e => setStockReportEndDate(e.target.value)} />
              </div>
            </div>

            <Card className="border-none shadow-sm overflow-hidden">
              <CardContent className="p-0">
                <div className="max-h-[60vh] overflow-auto">
                  <Table>
                    <TableHeader className="sticky top-0 bg-white shadow-sm">
                      <TableRow className="bg-slate-50/30">
                        <TableHead className="text-xs font-bold uppercase">Product / Date</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center" colSpan={3}>Opening Stock</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center" colSpan={3}>Stock Added</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center" colSpan={3}>Sold Quantity</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center" colSpan={3}>Net Transfers</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center" colSpan={3}>Closing Stock</TableHead>
                      </TableRow>
                      <TableRow className="bg-slate-50/20">
                        <TableHead className="text-xs font-bold uppercase text-slate-500"></TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-blue-600">Dhaka</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-orange-600">CTG</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center">Total</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-blue-600">Dhaka</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-orange-600">CTG</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center">Total</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-blue-600">Dhaka</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-orange-600">CTG</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center">Total</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-blue-600">Dhaka</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-orange-600">CTG</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center">Total</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-blue-600">Dhaka</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center text-orange-600">CTG</TableHead>
                        <TableHead className="text-xs font-bold uppercase text-center">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stockReportRows.map(item => (
                        <TableRow key={`${item.product.id}-${item.date}`} className="hover:bg-slate-50/50 transition-colors">
                          <TableCell className="py-4">
                            <div className="font-bold text-slate-900">{item.product.name}</div>
                            <div className="text-[10px] text-slate-500">{item.product.version} · {item.date}</div>
                          </TableCell>
                          <TableCell className="text-center">{item.openingStock.dhaka}</TableCell>
                          <TableCell className="text-center">{item.openingStock.chittagong}</TableCell>
                          <TableCell className="text-center font-bold bg-slate-50">{item.openingStock.total}</TableCell>
                          <TableCell className="text-center text-green-600">{item.added.dhaka}</TableCell>
                          <TableCell className="text-center text-green-600">{item.added.chittagong}</TableCell>
                          <TableCell className="text-center font-bold bg-slate-50 text-green-600">{item.added.total}</TableCell>
                          <TableCell className="text-center text-red-600">{item.sold.dhaka}</TableCell>
                          <TableCell className="text-center text-red-600">{item.sold.chittagong}</TableCell>
                          <TableCell className="text-center font-bold bg-slate-50 text-red-600">{item.sold.total}</TableCell>
                          <TableCell className="text-center">{item.transferredIn.dhaka - item.transferredOut.dhaka}</TableCell>
                          <TableCell className="text-center">{item.transferredIn.chittagong - item.transferredOut.chittagong}</TableCell>
                          <TableCell className="text-center font-bold bg-slate-50">
                            {item.transferredIn.total - item.transferredOut.total}
                          </TableCell>
                          <TableCell className="text-center">{item.closingStock.dhaka}</TableCell>
                          <TableCell className="text-center">{item.closingStock.chittagong}</TableCell>
                          <TableCell className="text-center font-bold bg-slate-50">{item.closingStock.total}</TableCell>
                        </TableRow>
                      ))}
                      {stockReportRows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={16} className="py-8 text-center text-sm text-slate-500">
                            No stock statement is available for this date range. Choose a date on or after the product cutover date.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </DialogContent>
      </Dialog>
    </Layout>
  );
};

export default StockBalance;
