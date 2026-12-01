import React, { useState } from 'react';
import {
  Cpu,
  FileUp,
  Fingerprint,
  Link2,
  Play,
  Plus,
  Radio,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import type {
  AttendanceRecord,
  BiometricBrand,
  BiometricDevice,
  Employee,
  TenantConfig,
} from '../../types/erp';
import { apiRequest } from '../../utils/api';
import { formatMinutesAsHours } from '../../utils/security';

interface BiometricModuleProps {
  tenant: TenantConfig;
  devices: BiometricDevice[];
  employees: Employee[];
  attendance: AttendanceRecord[];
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

  // Method A: Importer
  const [importDeviceSerial, setImportDeviceSerial] = useState(devices[0]?.serialNumber || '');
  const [rawLogText, setRawLogText] = useState('');
  const [importLoading, setImportLoading] = useState(false);

  // Method B: Live Simulator
  const [simDeviceSerial, setSimDeviceSerial] = useState(devices[0]?.serialNumber || '');
  const [simBioId, setSimBioId] = useState(employees[0]?.biometricId || '101');
  const [simDateTime, setSimDateTime] = useState(() => {
    const now = new Date();
    return `${now.toISOString().slice(0, 10)}T${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
  });
  const [simLoading, setSimLoading] = useState(false);
  const [simResponse, setSimResponse] = useState<string | null>(null);

  // Mapping inline edits
  const [bioEdits, setBioEdits] = useState<Record<string, string>>({});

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
      setNotice({ type: 'ok', text: 'Biometric terminal registered with unique Cloud Push Token.' });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to register device.' });
    }
  };

  const handleDeleteDevice = async (id: string) => {
    await apiRequest(`/api/biometric/devices/${id}`, { method: 'DELETE' });
    await onRefresh();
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
  };

  const loadSamplePunchLog = () => {
    const today = new Date().toISOString().slice(0, 10);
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
          ? ` Unmapped Biometric IDs skipped: ${res.unmatchedIds.join(', ')}.`
          : '';
      setNotice({
        type: 'ok',
        text: `Parsed ${res.totalPunchesParsed} raw punches and updated ${res.matchedRecords} attendance records.${warn}`,
      });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Import failed.' });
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
      const payload = {
        serialNumber: selectedDev?.serialNumber,
        pushToken: selectedDev?.pushToken,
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
        text: `Live biometric punch processed for ${res.attendance.employeeName}: Sign-In ${res.attendance.signIn || '--'}, Sign-Out ${res.attendance.signOut || '--'}, Late ${res.attendance.lateMinutes}m, OT ${res.attendance.overtimeMinutes}m.`,
      });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Simulation failed.' });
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
      setNotice({ type: 'ok', text: `Updated Biometric Punch ID mapping for ${employeeId}.` });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Mapping update failed.' });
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
            Universal Biometric Machine Integration
          </h2>
          <p className="text-sm text-slate-500">
            eSSL · ZKTeco · Matrix · Realtime · BioMax · Hikvision — USB/CSV/DAT Importer & Live Cloud Push API
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {[
            { id: 'devices', label: 'Device Registry' },
            { id: 'importer', label: 'USB / CSV / DAT Importer' },
            { id: 'webhook', label: 'Cloud Push & Simulator' },
            { id: 'mapping', label: 'Biometric ID Mapping' },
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
              {devices.length} registered biometric terminals · {devices.filter((d) => d.status === 'Online').length} online
            </div>
            <button
              type="button"
              onClick={() => setShowAddDevice((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Register Biometric Machine</span>
            </button>
          </div>

          {showAddDevice && (
            <form
              onSubmit={handleAddDevice}
              className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Device Name</label>
                <input
                  required
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="Library Gate Terminal"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Serial Number</label>
                <input
                  required
                  value={devSerial}
                  onChange={(e) => setDevSerial(e.target.value)}
                  placeholder="ZKT-F18-9940"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Brand</label>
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
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Model</label>
                <input
                  value={devModel}
                  onChange={(e) => setDevModel(e.target.value)}
                  placeholder="X990 / K40 Pro / DS-K1T"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Branch</label>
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
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Physical Location</label>
                <input
                  value={devLocation}
                  onChange={(e) => setDevLocation(e.target.value)}
                  placeholder="Ground Floor Reception"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDevice(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Save Device
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Device & Brand</th>
                  <th className="px-4 py-3 font-semibold">Serial Number</th>
                  <th className="px-4 py-3 font-semibold">Branch / Location</th>
                  <th className="px-4 py-3 font-semibold">API Push Token</th>
                  <th className="px-4 py-3 font-semibold">Last Sync</th>
                  <th className="px-4 py-3 font-semibold text-right">Punches</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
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
                      {dev.lastSyncAt ? dev.lastSyncAt.replace('T', ' ').slice(0, 16) : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {dev.totalPunchesSynced}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          dev.status === 'Online' ? 'text-[#2e9e6b]' : 'text-amber-600'
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5" />
                        <span>{dev.status}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteDevice(dev.id)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="Remove Device"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
                  Method A — Universal Punch Log Importer (.csv / .txt / .dat)
                </h3>
              </div>
              <button
                type="button"
                onClick={loadSamplePunchLog}
                className="text-xs font-semibold text-[#0077d9] hover:underline cursor-pointer"
              >
                Load Sample eSSL / ZKTeco Log
              </button>
            </div>

            <p className="text-xs text-slate-500">
              Upload USB exports from any eSSL, ZKTeco, Matrix, BioMax, Realtime, or Hikvision device. First punch is automatically matched as Sign-In and last punch as Sign-Out.
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Source Terminal</label>
                <select
                  value={importDeviceSerial}
                  onChange={(e) => setImportDeviceSerial(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  <option value="USB-OFFLINE">USB Flash Drive Export</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.serialNumber}>
                      {d.deviceName} ({d.serialNumber})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  Upload .csv / .txt / .dat File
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
                Raw Punch Log Data (BiometricID, Date, Time)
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
              <span>{importLoading ? 'Processing Punches...' : 'Parse & Sync to Attendance'}</span>
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5">
            <h3 className="text-base font-bold text-[#072f5e]">Recent Biometric Attendance Sync</h3>
            <div className="divide-y divide-slate-100 text-xs">
              {recentBioLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2.5 gap-2">
                  <div>
                    <div className="font-semibold text-[#072f5e]">
                      {log.employeeName} <span className="font-mono text-slate-400">#{log.biometricId}</span>
                    </div>
                    <div className="text-slate-500">
                      {log.date} · {log.source}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-semibold text-[#072f5e]">
                      {log.signIn || '--'} → {log.signOut || '--'}
                    </div>
                    <div className="text-slate-500">
                      {formatMinutesAsHours(log.workingMinutes)} · Late {log.lateMinutes}m · OT {log.overtimeMinutes}m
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
                Method B — Live Cloud Push Webhook Endpoint
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Configure your cloud-enabled eSSL, ZKTeco ADMS, Matrix, or Hikvision device to push real-time attendance events to:
            </p>
            <div className="rounded-lg border border-slate-200 bg-[#072f5e] p-4 font-mono text-xs text-white space-y-2 overflow-x-auto">
              <div className="text-[#18a4d9]">POST {window.location.origin}/api/biometric_push.php</div>
              <div className="text-slate-300">Header: X-Device-Token: {devices[0]?.pushToken || 'te_bio_token'}</div>
              <pre className="text-slate-200">{`{
  "serialNumber": "${devices[0]?.serialNumber || 'ESSL-X990-2601'}",
  "biometricId": "101",
  "timestamp": "2026-11-22T08:32:00"
}`}</pre>
            </div>
            <div className="text-xs text-slate-500">
              Every incoming webhook verifies the device push token, maps the Biometric ID to the employee shift, computes late minutes & overtime, and writes an immutable entry to the Security Audit Log.
            </div>
          </div>

          <form
            onSubmit={handleSimulateLivePunch}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-6"
          >
            <div className="flex items-center gap-2">
              <Fingerprint className="h-5 w-5 text-[#2e9e6b]" />
              <h3 className="text-base font-bold text-[#072f5e]">
                Simulate Live Biometric Punch
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Biometric Device</label>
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
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Employee (Biometric ID)</label>
                <select
                  value={simBioId}
                  onChange={(e) => setSimBioId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.biometricId}>
                      #{emp.biometricId || 'Unmapped'} — {emp.name} ({emp.employeeId})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">Punch Date & Time</label>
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
              <span>{simLoading ? 'Sending Push...' : 'Simulate Live Biometric Punch'}</span>
            </button>

            {simResponse && (
              <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-[#072f5e] overflow-x-auto">
                {simResponse}
              </pre>
            )}
          </form>
        </div>
      )}

      {/* TAB 4: Employee Biometric ID Mapping */}
      {activeTab === 'mapping' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
              <tr>
                <th className="px-4 py-3 font-semibold">Employee ID</th>
                <th className="px-4 py-3 font-semibold">Name & Department</th>
                <th className="px-4 py-3 font-semibold">Branch</th>
                <th className="px-4 py-3 font-semibold">Machine Biometric / Punch ID</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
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
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSaveMapping(emp.employeeId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0077d9] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Save Mapping</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
