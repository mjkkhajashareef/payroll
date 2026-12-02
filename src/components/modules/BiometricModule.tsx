import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Edit3,
  FileUp,
  Fingerprint,
  Link2,
  Play,
  Plus,
  Power,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
import { translateSource, translateStatus, tx, type Language } from '../../i18n/translations';
import type {
  AttendanceRecord,
  BiometricBrand,
  BiometricDevice,
  Employee,
  TenantConfig,
} from '../../types/erp';
import { apiRequest } from '../../utils/api';
import { formatMinutesAsHours, getLocalTodayDate } from '../../utils/security';

interface BiometricModuleProps {
  tenant: TenantConfig;
  devices: BiometricDevice[];
  employees: Employee[];
  attendance: AttendanceRecord[];
  lang: Language;
  onRefresh: () => Promise<void>;
}

const BRANDS: BiometricBrand[] = [
  'eSSL',
  'ZKTeco',
  'Matrix',
  'Realtime',
  'BioMax',
  'Hikvision',
  'Generic',
];

export const BiometricModule: React.FC<BiometricModuleProps> = ({
  tenant,
  devices,
  employees,
  attendance,
  lang,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<'devices' | 'importer' | 'webhook' | 'mapping'>('devices');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add device form
  const [showAddDevice, setShowAddDevice] = useState(false);
  const [devName, setDevName] = useState('');
  const [devSerial, setDevSerial] = useState('');
  const [devBrand, setDevBrand] = useState<BiometricBrand>('eSSL');
  const [devModel, setDevModel] = useState('');
  const [devBranch, setDevBranch] = useState(tenant.branches[0] || 'Main Campus');
  const [devLocation, setDevLocation] = useState('');

  // Edit device modal
  const [editingDevice, setEditingDevice] = useState<BiometricDevice | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [editDevForm, setEditDevForm] = useState({
    deviceName: '',
    serialNumber: '',
    brand: 'eSSL' as BiometricBrand,
    model: '',
    branch: tenant.branches[0] || 'Main Campus',
    location: '',
    status: 'Online' as BiometricDevice['status'],
  });

  // Method A: Importer
  const [importDeviceSerial, setImportDeviceSerial] = useState(devices[0]?.serialNumber || 'USB-OFFLINE');
  const [rawLogText, setRawLogText] = useState('');
  const [importLoading, setImportLoading] = useState(false);

  // Method B: Live Simulator
  const [simDeviceSerial, setSimDeviceSerial] = useState(devices[0]?.serialNumber || '');
  const [simBioId, setSimBioId] = useState(
    employees.find((e) => e.biometricId)?.biometricId || employees[0]?.biometricId || ''
  );
  const [simDateTime, setSimDateTime] = useState(() => {
    const now = new Date();
    return `${getLocalTodayDate()}T${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
  });
  const [simLoading, setSimLoading] = useState(false);
  const [simResponse, setSimResponse] = useState<string | null>(null);

  // Mapping inline edits
  const [bioEdits, setBioEdits] = useState<Record<string, string>>({});

  useEffect(() => {
    setDevBranch(tenant.branches[0] || 'Main Campus');
  }, [tenant]);

  useEffect(() => {
    if (devices.length === 0) {
      setImportDeviceSerial('USB-OFFLINE');
      setSimDeviceSerial('');
      return;
    }
    if (importDeviceSerial !== 'USB-OFFLINE' && !devices.some((d) => d.serialNumber === importDeviceSerial)) {
      setImportDeviceSerial(devices[0].serialNumber);
    }
    if (!devices.some((d) => d.serialNumber === simDeviceSerial)) {
      setSimDeviceSerial(devices[0].serialNumber);
    }
  }, [devices, importDeviceSerial, simDeviceSerial]);

  useEffect(() => {
    if (employees.length === 0) {
      setSimBioId('');
      return;
    }
    if (!simBioId || !employees.some((e) => e.biometricId === simBioId)) {
      setSimBioId(employees.find((e) => e.biometricId)?.biometricId || employees[0]?.biometricId || '');
    }
  }, [employees, simBioId]);

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiRequest('/api/biometric/devices', {
        method: 'POST',
        body: JSON.stringify({
          deviceName: devName,
          serialNumber: devSerial,
          brand: devBrand,
          model: devModel,
          branch: devBranch,
          location: devLocation,
        }),
      });
      setDevName('');
      setDevSerial('');
      setDevModel('');
      setDevLocation('');
      setShowAddDevice(false);
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          'Biometric terminal registered with unique Cloud Push Token.',
          'بایومیٹرک مشین منفرد کلاؤڈ پش ٹوکن کے ساتھ رجسٹر ہو گئی۔'
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : tx(lang, 'Failed to register device.', 'مشین رجسٹر نہیں ہو سکی۔'),
      });
    }
  };

  const openEditDevice = (dev: BiometricDevice) => {
    setModalError(null);
    setEditingDevice(dev);
    setEditDevForm({
      deviceName: dev.deviceName,
      serialNumber: dev.serialNumber,
      brand: dev.brand,
      model: dev.model,
      branch: dev.branch,
      location: dev.location,
      status: dev.status,
    });
  };

  const handleUpdateDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDevice) return;
    setNotice(null);
    setModalError(null);
    try {
      await apiRequest(`/api/biometric/devices/${editingDevice.id}`, {
        method: 'PUT',
        body: JSON.stringify(editDevForm),
      });
      setEditingDevice(null);
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          `Updated biometric terminal "${editDevForm.deviceName}".`,
          `بایومیٹرک مشین "${editDevForm.deviceName}" اپ ڈیٹ ہو گئی۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : tx(lang, 'Failed to update device.', 'مشین اپ ڈیٹ نہیں ہو سکی۔')
      );
    }
  };

  const handleToggleDeviceStatus = async (dev: BiometricDevice) => {
    setNotice(null);
    const nextStatus: BiometricDevice['status'] = dev.status === 'Disabled' ? 'Online' : 'Disabled';
    try {
      await apiRequest(`/api/biometric/devices/${dev.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          nextStatus === 'Disabled'
            ? `Device "${dev.deviceName}" deactivated. Incoming punches will be blocked.`
            : `Device "${dev.deviceName}" reactivated (Online).`,
          nextStatus === 'Disabled'
            ? `مشین "${dev.deviceName}" غیر فعال کر دی گئی۔ اب اس سے آنے والے پنچ بلاک ہوں گے۔`
            : `مشین "${dev.deviceName}" دوبارہ فعال (آن لائن) کر دی گئی۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : tx(lang, 'Could not change device status.', 'مشین کی کیفیت تبدیل نہیں ہو سکی۔'),
      });
    }
  };

  const handleDeleteDevice = async (id: string) => {
    setNotice(null);
    try {
      await apiRequest(`/api/biometric/devices/${id}`, { method: 'DELETE' });
      setNotice({
        type: 'ok',
        text: tx(lang, 'Biometric terminal removed.', 'بایومیٹرک مشین حذف کر دی گئی۔'),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : tx(lang, 'Could not remove device.', 'مشین حذف نہیں ہو سکی۔'),
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawLogText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const loadSamplePunchLog = () => {
    const today = getLocalTodayDate();
    setRawLogText(
      [
        `# Sample eSSL / ZKTeco / BioMax Universal Punch Log`,
        `101,${today},08:22:14`,
        `101,${today},15:48:02`,
        `102,${today},08:46:19`,
        `102,${today},16:05:31`,
        `107,${today},13:55:00`,
        `107,${today},20:45:12`,
        `108\t${today} 09:48:11`,
        `108\t${today} 17:38:04`,
      ].join('\n')
    );
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setImportLoading(true);
    try {
      const res = await apiRequest<{
        totalPunchesParsed: number;
        matchedRecords: number;
        unmatchedIds: string[];
      }>('/api/biometric/import', {
        method: 'POST',
        body: JSON.stringify({
          rawLogText,
          deviceSerial: importDeviceSerial,
        }),
      });
      const warn =
        res.unmatchedIds.length > 0
          ? tx(
              lang,
              ` Unmapped Biometric IDs skipped: ${res.unmatchedIds.join(', ')}.`,
              ` غیر میپ شدہ بایومیٹرک آئی ڈیز چھوڑ دی گئیں: ${res.unmatchedIds.join(', ')}۔`
            )
          : '';
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          `Parsed ${res.totalPunchesParsed} raw punches and updated ${res.matchedRecords} attendance records.${warn}`,
          `${res.totalPunchesParsed} پنچز پڑھے گئے اور ${res.matchedRecords} حاضری ریکارڈ اپ ڈیٹ ہوئے۔${warn}`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : tx(lang, 'Import failed.', 'درآمد ناکام رہی۔') });
    } finally {
      setImportLoading(false);
    }
  };

  const handleSimulateLivePunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSimResponse(null);
    setSimLoading(true);
    try {
      const selectedDev = devices.find((d) => d.serialNumber === simDeviceSerial) || devices[0];
      if (!selectedDev) {
        setNotice({
          type: 'err',
          text: tx(lang, 'Please register at least one biometric device first.', 'پہلے کم از کم ایک بایومیٹرک مشین رجسٹر کریں۔'),
        });
        setSimLoading(false);
        return;
      }
      const payload = {
        serialNumber: selectedDev.serialNumber,
        pushToken: selectedDev.pushToken,
        biometricId: simBioId,
        timestamp: simDateTime.length === 16 ? `${simDateTime}:00` : simDateTime,
      };
      const res = await apiRequest<{ ok: boolean; attendance: AttendanceRecord }>(
        '/api/biometric_push.php',
        {
          method: 'POST',
          headers: {
            'X-Device-Token': selectedDev?.pushToken || '',
          },
          body: JSON.stringify(payload),
        }
      );
      setSimResponse(JSON.stringify(res.attendance, null, 2));
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          `Live biometric punch processed for ${res.attendance.employeeName}: Sign-In ${res.attendance.signIn || '--'}, Sign-Out ${res.attendance.signOut || '--'}, Late ${res.attendance.lateMinutes}m, OT ${res.attendance.overtimeMinutes}m.`,
          `${res.attendance.employeeName} کا لائیو بایومیٹرک پنچ درج: آمد ${res.attendance.signIn || '--'}، رخصت ${res.attendance.signOut || '--'}، تاخیر ${res.attendance.lateMinutes} منٹ، اوور ٹائم ${res.attendance.overtimeMinutes} منٹ۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : tx(lang, 'Simulation failed.', 'ٹیسٹ ناکام رہا۔') });
    } finally {
      setSimLoading(false);
    }
  };

  const handleSaveMapping = async (employeeId: string) => {
    const bioId = bioEdits[employeeId];
    if (bioId === undefined) return;
    try {
      await apiRequest('/api/biometric/map-employee', {
        method: 'POST',
        body: JSON.stringify({ employeeId, biometricId: bioId }),
      });
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          `Updated Biometric Punch ID mapping for ${employeeId}.`,
          `${employeeId} کی بایومیٹرک پنچ آئی ڈی میپنگ محفوظ ہو گئی۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : tx(lang, 'Mapping update failed.', 'میپنگ اپ ڈیٹ نہیں ہو سکی۔'),
      });
    }
  };

  const recentBioLogs = attendance
    .filter((a) => a.source === 'Biometric Cloud' || a.source === 'Biometric USB')
    .slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            {tx(lang, 'Universal Biometric Machine Integration', 'یونیورسل بایومیٹرک مشین انٹیگریشن')}
          </h2>
          <p className="text-sm text-slate-500">
            eSSL · ZKTeco · Matrix · Realtime · BioMax · Hikvision —{' '}
            {tx(lang, 'USB/CSV/DAT Importer & Live Cloud Push API', 'USB/CSV/DAT لاگ امپورٹر اور لائیو کلاؤڈ پش API')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {[
            { id: 'devices', label: tx(lang, 'Device Registry', 'رجسٹرڈ مشینیں') },
            { id: 'importer', label: tx(lang, 'USB / CSV / DAT Importer', 'USB / CSV لاگ امپورٹر') },
            { id: 'webhook', label: tx(lang, 'Cloud Push & Simulator', 'کلاؤڈ پش اور ٹیسٹ') },
            { id: 'mapping', label: tx(lang, 'Biometric ID Mapping', 'بایومیٹرک آئی ڈی میپنگ') },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[#0077d9] text-white'
                  : 'text-slate-600 hover:bg-[#eef4fc] hover:text-[#072f5e]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* TAB 1: Device Registry */}
      {activeTab === 'devices' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-slate-500">
              {devices.length} {tx(lang, 'registered biometric terminals', 'بایومیٹرک مشینیں رجسٹرڈ')} ·{' '}
              {devices.filter((d) => d.status === 'Online').length} {translateStatus('Online', lang)}
            </div>
            <button
              type="button"
              onClick={() => setShowAddDevice((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{tx(lang, 'Register Biometric Machine', 'نئی بایومیٹرک مشین رجسٹر کریں')}</span>
            </button>
          </div>

          {showAddDevice && (
            <form
              onSubmit={handleAddDevice}
              className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Device Name', 'مشین کا نام')}
                </label>
                <input
                  required
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder={tx(lang, 'Library Gate Terminal', 'لائبریری گیٹ ٹرمینل')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Serial Number', 'سیریل نمبر')}
                </label>
                <input
                  required
                  value={devSerial}
                  onChange={(e) => setDevSerial(e.target.value)}
                  placeholder="ZKT-F18-9940"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Brand', 'برانڈ / کمپنی')}
                </label>
                <select
                  value={devBrand}
                  onChange={(e) => setDevBrand(e.target.value as BiometricBrand)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  {BRANDS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Model', 'ماڈل')}
                </label>
                <input
                  value={devModel}
                  onChange={(e) => setDevModel(e.target.value)}
                  placeholder="X990 / K40 Pro / DS-K1T"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Branch', 'برانچ')}
                </label>
                <select
                  value={devBranch}
                  onChange={(e) => setDevBranch(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  {tenant.branches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Physical Location', 'نصب کرنے کی جگہ')}
                </label>
                <input
                  value={devLocation}
                  onChange={(e) => setDevLocation(e.target.value)}
                  placeholder={tx(lang, 'Ground Floor Reception', 'گراؤنڈ فلور ریسپشن')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDevice(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  {tx(lang, 'Cancel', 'منسوخ کریں')}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {tx(lang, 'Save Device', 'مشین محفوظ کریں')}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                <tr>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Device & Brand', 'مشین اور برانڈ')}</th>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Serial Number', 'سیریل نمبر')}</th>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Branch / Location', 'برانچ اور جگہ')}</th>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'API Push Token', 'پش ٹوکن')}</th>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Last Sync', 'آخری سنک')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Punches', 'پنچز')}</th>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Status', 'کیفیت')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Action', 'اقدامات')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {devices.map((dev) => (
                  <tr key={dev.id} className="hover:bg-[#f4f7fb]/60">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#072f5e]">{dev.deviceName}</div>
                      <div className="text-slate-500">{dev.brand} · {dev.model}</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-medium text-[#072f5e]">{dev.serialNumber}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{dev.branch}</div>
                      <div className="text-slate-500">{dev.location}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">{dev.pushToken}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 tabular-nums">
                      {dev.lastSyncAt ? dev.lastSyncAt.replace('T', ' ').slice(0, 16) : tx(lang, 'Never', 'کبھی نہیں')}
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-semibold tabular-nums">
                      {dev.totalPunchesSynced}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          dev.status === 'Online'
                            ? 'text-[#2e9e6b]'
                            : dev.status === 'Disabled'
                            ? 'text-red-600'
                            : 'text-amber-600'
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5" />
                        <span>{translateStatus(dev.status, lang)}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-end">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleDeviceStatus(dev)}
                          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                            dev.status === 'Disabled'
                              ? 'bg-emerald-50 text-[#2e9e6b] hover:bg-emerald-100'
                              : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                          }`}
                          title={
                            dev.status === 'Disabled'
                              ? tx(lang, 'Activate Device', 'مشین فعال کریں')
                              : tx(lang, 'Deactivate Device', 'مشین غیر فعال کریں')
                          }
                        >
                          <Power className="h-3 w-3" />
                          <span>
                            {dev.status === 'Disabled'
                              ? tx(lang, 'Activate', 'فعال کریں')
                              : tx(lang, 'Deactivate', 'معطل کریں')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditDevice(dev)}
                          className="rounded p-1.5 text-slate-500 hover:bg-[#eef4fc] hover:text-[#0077d9] cursor-pointer"
                          title={tx(lang, 'Edit Device', 'ترمیم کریں')}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDevice(dev.id)}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title={tx(lang, 'Remove Device', 'حذف کریں')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Method A — Universal Punch Log File Importer */}
      {activeTab === 'importer' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleImportSubmit}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileUp className="h-5 w-5 text-[#0077d9]" />
                <h3 className="text-base font-bold text-[#072f5e]">
                  {tx(
                    lang,
                    'Method A — Universal Punch Log Importer (.csv / .txt / .dat)',
                    'طریقہ اول — یونیورسل پنچ لاگ امپورٹر (.csv / .txt / .dat)'
                  )}
                </h3>
              </div>
              <button
                type="button"
                onClick={loadSamplePunchLog}
                className="text-xs font-semibold text-[#0077d9] hover:underline cursor-pointer"
              >
                {tx(lang, 'Load Sample eSSL / ZKTeco Log', 'نمونہ eSSL / ZKTeco لاگ بھریں')}
              </button>
            </div>

            <p className="text-xs text-slate-500">
              {tx(
                lang,
                'Upload USB exports from any eSSL, ZKTeco, Matrix, BioMax, Realtime, or Hikvision device. First punch is automatically matched as Sign-In and last punch as Sign-Out.',
                'کسی بھی eSSL، ZKTeco، Matrix، BioMax یا Hikvision مشین کی USB فائل اپ لوڈ کریں۔ پہلا پنچ خودکار آمد اور آخری پنچ رخصت شمار ہوگا۔'
              )}
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Source Terminal', 'مشین منتخب کریں')}
                </label>
                <select
                  value={importDeviceSerial}
                  onChange={(e) => setImportDeviceSerial(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  <option value="USB-OFFLINE">{tx(lang, 'USB Flash Drive Export', 'یو ایس بی فلیش ڈرائیو')}</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.serialNumber}>
                      {d.deviceName} ({d.serialNumber})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Upload .csv / .txt / .dat File', '.csv / .txt / .dat فائل اپ لوڈ کریں')}
                </label>
                <input
                  type="file"
                  accept=".csv,.txt,.dat"
                  onChange={handleFileUpload}
                  className="block w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-1.5 text-xs text-[#072f5e]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Raw Punch Log Data (BiometricID, Date, Time)', 'خام پنچ لاگ ڈیٹا (BiometricID, Date, Time)')}
              </label>
              <textarea
                rows={8}
                required
                value={rawLogText}
                onChange={(e) => setRawLogText(e.target.value)}
                placeholder={'101,2026-11-22,08:25:10\n101,2026-11-22,15:40:00'}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] p-3 font-mono text-xs text-[#072f5e] focus:border-[#0077d9] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={importLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0077d9] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0062b5] disabled:opacity-60 cursor-pointer"
            >
              <FileUp className="h-4 w-4" />
              <span>
                {importLoading
                  ? tx(lang, 'Processing Punches...', 'پنچز پراسیس ہو رہے ہیں...')
                  : tx(lang, 'Parse & Sync to Attendance', 'پنچز پڑھیں اور حاضری میں محفوظ کریں')}
              </span>
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5">
            <h3 className="text-base font-bold text-[#072f5e]">
              {tx(lang, 'Recent Biometric Attendance Sync', 'حالیہ بایومیٹرک حاضری سنک')}
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {recentBioLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2.5 gap-2">
                  <div>
                    <div className="font-semibold text-[#072f5e]">
                      {log.employeeName} <span className="font-mono text-slate-400">#{log.biometricId}</span>
                    </div>
                    <div className="text-slate-500">
                      {log.date} · {translateSource(log.source, lang)}
                    </div>
                  </div>
                  <div className="text-end font-mono tabular-nums">
                    <div className="font-semibold text-[#072f5e]">
                      {log.signIn || '--'} → {log.signOut || '--'}
                    </div>
                    <div className="text-slate-500">
                      {formatMinutesAsHours(log.workingMinutes)} · {tx(lang, 'Late', 'تاخیر')} {log.lateMinutes}m · {tx(lang, 'OT', 'اوور ٹائم')} {log.overtimeMinutes}m
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Method B — Cloud Push Webhook & Simulator */}
      {activeTab === 'webhook' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-6">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-[#0077d9]" />
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, 'Method B — Live Cloud Push Webhook Endpoint', 'طریقہ دوم — لائیو کلاؤڈ پش ویب ہک ایڈریس')}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {tx(
                lang,
                'Configure your cloud-enabled eSSL, ZKTeco ADMS, Matrix, or Hikvision device to push real-time attendance events to:',
                'اپنی انٹرنیٹ سے جڑی eSSL، ZKTeco، Matrix یا Hikvision مشین کو درج ذیل سرور پتے پر لائیو ڈیٹا بھیجنے کے لیے سیٹ کریں:'
              )}
            </p>
            <div dir="ltr" className="rounded-lg border border-slate-200 bg-[#072f5e] p-4 font-mono text-xs text-white space-y-2 overflow-x-auto">
              <div className="text-[#18a4d9]">POST {window.location.origin}/api/biometric_push.php</div>
              <div className="text-slate-300">Header: X-Device-Token: {devices[0]?.pushToken || 'te_bio_token'}</div>
              <pre className="text-slate-200">{`{
  "serialNumber": "${devices[0]?.serialNumber || 'ESSL-X990-2601'}",
  "biometricId": "101",
  "timestamp": "2026-11-22T08:32:00"
}`}</pre>
            </div>
            <div className="text-xs text-slate-500">
              {tx(
                lang,
                'Every incoming webhook verifies the device push token, maps the Biometric ID to the employee shift, computes late minutes & overtime, and writes an immutable entry to the Security Audit Log.',
                'ہر آنے والا پنچ ٹوکن کی تصدیق کرتا ہے، ملازم کی شفٹ کے مطابق تاخیر و اوور ٹائم شمار کرتا ہے اور سیکیورٹی آڈٹ لاگ میں اندراج کرتا ہے۔'
              )}
            </div>
          </div>

          <form
            onSubmit={handleSimulateLivePunch}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-6"
          >
            <div className="flex items-center gap-2">
              <Fingerprint className="h-5 w-5 text-[#2e9e6b]" />
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, 'Simulate Live Biometric Punch', 'لائیو بایومیٹرک پنچ ٹیسٹ کریں')}
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Biometric Device', 'بایومیٹرک مشین')}
                </label>
                <select
                  value={simDeviceSerial}
                  onChange={(e) => setSimDeviceSerial(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.serialNumber}>
                      {d.brand} · {d.deviceName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Employee (Biometric ID)', 'ملازم (بایومیٹرک آئی ڈی)')}
                </label>
                <select
                  value={simBioId}
                  onChange={(e) => setSimBioId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.biometricId}>
                      #{emp.biometricId || '--'} — {emp.name} ({emp.employeeId})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Punch Date & Time', 'پنچ کی تاریخ اور وقت')}
              </label>
              <input
                type="datetime-local"
                value={simDateTime}
                onChange={(e) => setSimDateTime(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
              />
            </div>

            <button
              type="submit"
              disabled={simLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2e9e6b] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#248257] disabled:opacity-60 cursor-pointer"
            >
              <Play className="h-4 w-4" />
              <span>
                {simLoading
                  ? tx(lang, 'Sending Push...', 'بھیجا جا رہا ہے...')
                  : tx(lang, 'Simulate Live Biometric Punch', 'لائیو بایومیٹرک پنچ چلائیں')}
              </span>
            </button>

            {simResponse && (
              <pre dir="ltr" className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-[#072f5e] overflow-x-auto">
                {simResponse}
              </pre>
            )}
          </form>
        </div>
      )}

      {/* TAB 4: Employee Biometric ID Mapping */}
      {activeTab === 'mapping' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
              <tr>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Employee ID', 'ملازم آئی ڈی')}</th>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Name & Department', 'نام اور شعبہ')}</th>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Branch', 'برانچ')}</th>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Machine Biometric / Punch ID', 'مشین بایومیٹرک / پنچ آئی ڈی')}</th>
                <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Action', 'اقدامات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => {
                const currentVal = bioEdits[emp.employeeId] ?? emp.biometricId;
                return (
                  <tr key={emp.id} className="hover:bg-[#f4f7fb]/60">
                    <td className="px-4 py-3 font-mono font-semibold text-[#072f5e]">{emp.employeeId}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#072f5e]">{emp.name}</div>
                      <div className="text-slate-500">{emp.department} · {emp.designation}</div>
                    </td>
                    <td className="px-4 py-3">{emp.branch}</td>
                    <td className="px-4 py-3">
                      <input
                        type="text"
                        value={currentVal}
                        onChange={(e) =>
                          setBioEdits((prev) => ({ ...prev, [emp.employeeId]: e.target.value }))
                        }
                        placeholder="e.g. 101"
                        className="w-32 rounded-lg border border-slate-200 bg-[#eef4fc] px-2.5 py-1.5 font-mono text-xs text-[#072f5e]"
                      />
                    </td>
                    <td className="px-4 py-3 text-end">
                      <button
                        type="button"
                        onClick={() => handleSaveMapping(emp.employeeId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0077d9] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>{tx(lang, 'Save Mapping', 'میپنگ محفوظ کریں')}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Biometric Device Modal */}
      {editingDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleUpdateDevice}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, `Edit Biometric Device: ${editingDevice.serialNumber}`, `بایومیٹرک مشین میں ترمیم: ${editingDevice.serialNumber}`)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Device Name', 'مشین کا نام')}</label>
                <input
                  required
                  value={editDevForm.deviceName}
                  onChange={(e) => setEditDevForm({ ...editDevForm, deviceName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Serial Number', 'سیریل نمبر')}</label>
                <input
                  required
                  value={editDevForm.serialNumber}
                  onChange={(e) => setEditDevForm({ ...editDevForm, serialNumber: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Brand', 'برانڈ')}</label>
                <select
                  value={editDevForm.brand}
                  onChange={(e) => setEditDevForm({ ...editDevForm, brand: e.target.value as BiometricBrand })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {BRANDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Model', 'ماڈل')}</label>
                <input
                  value={editDevForm.model}
                  onChange={(e) => setEditDevForm({ ...editDevForm, model: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Branch', 'برانچ')}</label>
                <select
                  value={editDevForm.branch}
                  onChange={(e) => setEditDevForm({ ...editDevForm, branch: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Location', 'جگہ')}</label>
                <input
                  value={editDevForm.location}
                  onChange={(e) => setEditDevForm({ ...editDevForm, location: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Status', 'کیفیت')}</label>
                <select
                  value={editDevForm.status}
                  onChange={(e) => setEditDevForm({ ...editDevForm, status: e.target.value as BiometricDevice['status'] })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  <option value="Online">{translateStatus('Online', lang)}</option>
                  <option value="Offline">{translateStatus('Offline', lang)}</option>
                  <option value="Disabled">{translateStatus('Disabled', lang)}</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0077d9] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tx(lang, 'Update Device', 'مشین اپ ڈیٹ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
