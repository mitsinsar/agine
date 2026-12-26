// Agine's small helper for Windows. Agine compiles it on the user's computer with the compiler that comes with Windows,
// which only knows C# 5. See src/windows/helper.ts.
//
//   run [--container <name>] --parent <pid> --read <folder>... --write <folder> -- <program> <arguments>...
//       Runs one program in an AppContainer: no network, no other programs, and of the user's files only those folders.
//       It ends with this helper, and with the program that started the helper.
//   trash <path>
//       Moves a file or folder to the Recycle Bin.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;

namespace Agine
{
    public static class Sandbox
    {
        const string AllPackages = "S-1-15-2-1";

        public static int Main(string[] args)
        {
            try
            {
                if (args.Length > 0 && args[0] == "run") return Run(args);
                if (args.Length == 2 && args[0] == "trash") { Trash(args[1]); return 0; }
                throw new ArgumentException("unknown command");
            }
            catch (Exception e)
            {
                Console.Error.WriteLine("The Windows sandbox did not start: " + e.Message);
                return 125;
            }
        }

        static int Run(string[] args)
        {
            List<string> read = new List<string>(), write = new List<string>();
            int at = 1, parentId = 0;
            string container = "Agine.Blender";                                             // the tests use others
            for (; at < args.Length && args[at] != "--"; at += 2)
            {
                if (at + 1 >= args.Length) throw new ArgumentException("a value is missing");
                if (args[at] == "--read") read.Add(args[at + 1]);
                else if (args[at] == "--write") write.Add(args[at + 1]);
                else if (args[at] == "--container") container = args[at + 1];
                else if (args[at] == "--parent") parentId = int.Parse(args[at + 1]);
                else throw new ArgumentException("unknown option " + args[at]);
            }
            if (at + 1 >= args.Length) throw new ArgumentException("the program is missing");
            string[] command = new string[args.Length - at - 1];
            Array.Copy(args, at + 1, command, 0, command.Length);

            string package, run = NewCapability();
            // One helper at a time: Windows says that a container exists before it is finished, and rights set at the same time overwrite each other.
            using (Mutex turn = new Mutex(false, "Local\\Agine.Blender.setup"))
            {
                try { if (!turn.WaitOne(30000)) throw new TimeoutException("another Agine is still setting it up"); }
                catch (AbandonedMutexException) { }                                         // that helper was stopped, and now it is our turn
                try
                {
                    package = Package(container);
                    foreach (string folder in read) if (!Readable(folder, package)) Allow(folder, package, FileSystemRights.ReadAndExecute);
                }
                finally { turn.ReleaseMutex(); }
            }
            // Only this one run has the capability, so one job cannot get at the folder of another.
            foreach (string folder in write)
            {
                RefuseLinks(folder);
                Allow(folder, run, FileSystemRights.Modify);
            }
            return Start(command, package, run, parentId);
        }

        /// <summary>The container's SID. Windows keeps the container, so it is only made once.</summary>
        static string Package(string container)
        {
            IntPtr sid;
            int hr = CreateAppContainerProfile(container, "Agine", "Runs Blender for Agine", IntPtr.Zero, 0, out sid);
            if (hr == unchecked((int)0x800700B7)) hr = DeriveAppContainerSidFromAppContainerName(container, out sid);      // it is there already
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);
            try { return new SecurityIdentifier(sid).Value; } finally { FreeSid(sid); }
        }

        static string NewCapability()
        {
            byte[] random = new byte[32];
            using (RandomNumberGenerator r = RandomNumberGenerator.Create()) r.GetBytes(random);
            StringBuilder sid = new StringBuilder("S-1-15-3-1024");
            for (int i = 0; i < random.Length; i += 4) sid.Append('-').Append(BitConverter.ToUInt32(random, i));
            return sid.ToString();
        }

        /// <summary>Program Files is open to every container. The app's own folders are opened once and stay so.</summary>
        static bool Readable(string folder, string package)
        {
            foreach (FileSystemAccessRule rule in new DirectoryInfo(folder).GetAccessControl(AccessControlSections.Access).GetAccessRules(true, true, typeof(SecurityIdentifier)))
                if ((rule.IdentityReference.Value == AllPackages || rule.IdentityReference.Value == package) && rule.AccessControlType == AccessControlType.Allow
                    && (rule.PropagationFlags & PropagationFlags.InheritOnly) == 0 && (rule.FileSystemRights & FileSystemRights.ReadAndExecute) == FileSystemRights.ReadAndExecute) return true;
            return false;
        }

        static void Allow(string folder, string sid, FileSystemRights rights)
        {
            DirectoryInfo at = new DirectoryInfo(folder);
            DirectorySecurity security = at.GetAccessControl(AccessControlSections.Access);
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid), rights, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            at.SetAccessControl(security);
        }

        /// <summary>An earlier step of the job may have left a link to somewhere else, and the rights must not go through it.</summary>
        static void RefuseLinks(string folder)
        {
            WIN32_FIND_DATA found;
            IntPtr search = FindFirstFile(Path.Combine(folder, "*"), out found);
            if (search == (IntPtr)(-1)) throw new Win32Exception();
            try
            {
                do
                {
                    if (found.cFileName == "." || found.cFileName == "..") continue;
                    FileAttributes about = (FileAttributes)found.dwFileAttributes;
                    string path = Path.Combine(folder, found.cFileName);
                    // links have the bit for "stands for another name"; files that OneDrive keeps do not
                    if ((about & FileAttributes.ReparsePoint) != 0 && (found.dwReserved0 & 0x20000000) != 0) throw new IOException("there is a link in the job folder: " + path);
                    if ((about & FileAttributes.Directory) != 0) RefuseLinks(path);
                } while (FindNextFile(search, out found));
            }
            finally { FindClose(search); }
        }

        static int Start(string[] command, string packageText, string runText, int parentId)
        {
            List<IntPtr> memory = new List<IntPtr>();
            IntPtr package = IntPtr.Zero, run = IntPtr.Zero, list = IntPtr.Zero, job = IntPtr.Zero, parent = IntPtr.Zero;
            PROCESS_INFORMATION process = new PROCESS_INFORMATION();
            try
            {
                if (parentId != 0)
                {
                    parent = OpenProcess(0x100000, false, parentId);                        // SYNCHRONIZE
                    Check(parent != IntPtr.Zero);
                }
                const int count = 3;
                IntPtr size = IntPtr.Zero;
                InitializeProcThreadAttributeList(IntPtr.Zero, count, 0, ref size);         // only asks for the size, so it always "fails"
                IntPtr room = Allocate(memory, (int)size);
                Check(InitializeProcThreadAttributeList(room, count, 0, ref size));
                list = room;

                // The program writes straight to where the helper's own output goes, and gets no other handle.
                IntPtr[] std = new IntPtr[3];
                IntPtr handles = Allocate(memory, 3 * IntPtr.Size);
                for (int i = 0; i < 3; i++)
                {
                    Check(DuplicateHandle(GetCurrentProcess(), GetStdHandle(-10 - i), GetCurrentProcess(), out std[i], 0, true, 2));
                    Marshal.WriteIntPtr(handles, i * IntPtr.Size, std[i]);
                }
                Check(UpdateProcThreadAttribute(list, 0, (IntPtr)HandleList, handles, (IntPtr)(3 * IntPtr.Size), IntPtr.Zero, IntPtr.Zero));

                Check(ConvertStringSidToSid(packageText, out package));
                Check(ConvertStringSidToSid(runText, out run));
                SID_AND_ATTRIBUTES capability = new SID_AND_ATTRIBUTES();
                capability.Sid = run;
                capability.Attributes = 4;                                                  // SE_GROUP_ENABLED
                IntPtr capabilityAt = Allocate(memory, Marshal.SizeOf(typeof(SID_AND_ATTRIBUTES)));
                Marshal.StructureToPtr(capability, capabilityAt, false);
                SECURITY_CAPABILITIES capabilities = new SECURITY_CAPABILITIES();           // none of Windows' own, so also no network
                capabilities.AppContainerSid = package;
                capabilities.Capabilities = capabilityAt;
                capabilities.CapabilityCount = 1;
                int length = Marshal.SizeOf(typeof(SECURITY_CAPABILITIES));
                IntPtr capabilitiesAt = Allocate(memory, length);
                Marshal.StructureToPtr(capabilities, capabilitiesAt, false);
                Check(UpdateProcThreadAttribute(list, 0, (IntPtr)SecurityCapabilities, capabilitiesAt, (IntPtr)length, IntPtr.Zero, IntPtr.Zero));
                IntPtr policy = Allocate(memory, 4);
                Marshal.WriteInt32(policy, 1);                                              // PROCESS_CREATION_CHILD_PROCESS_RESTRICTED
                Check(UpdateProcThreadAttribute(list, 0, (IntPtr)ChildProcessPolicy, policy, (IntPtr)4, IntPtr.Zero, IntPtr.Zero));

                STARTUPINFOEX start = new STARTUPINFOEX();
                start.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
                start.StartupInfo.dwFlags = 0x100;                                          // STARTF_USESTDHANDLES
                start.StartupInfo.hStdInput = std[0];
                start.StartupInfo.hStdOutput = std[1];
                start.StartupInfo.hStdError = std[2];
                start.lpAttributeList = list;
                StringBuilder line = new StringBuilder();
                foreach (string part in command) line.Append(line.Length == 0 ? "" : " ").Append(Quote(part));

                // Suspended, so that it is in the job before its first instruction. Detached, so that it brings no console process along.
                Check(CreateProcess(command[0], line, IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x8 | 0x80000, IntPtr.Zero, null, ref start, out process));
                try
                {
                    job = PutInJob(process.hProcess);
                    if (ResumeThread(process.hThread) == 0xFFFFFFFF) throw new Win32Exception();
                }
                catch
                {
                    TerminateProcess(process.hProcess, 1);
                    throw;
                }

                IntPtr[] either = parent == IntPtr.Zero ? new[] { process.hProcess } : new[] { process.hProcess, parent };
                uint ended = WaitForMultipleObjects((uint)either.Length, either, false, 0xFFFFFFFF);
                if (ended == 0xFFFFFFFF) throw new Win32Exception();
                int code = 1;
                if (ended == 0) Check(GetExitCodeProcess(process.hProcess, out code));
                return code;
            }
            finally
            {
                if (job != IntPtr.Zero) CloseHandle(job);                                   // stops anything that is left in it
                if (parent != IntPtr.Zero) CloseHandle(parent);
                if (process.hThread != IntPtr.Zero) CloseHandle(process.hThread);
                if (process.hProcess != IntPtr.Zero) CloseHandle(process.hProcess);
                if (list != IntPtr.Zero) DeleteProcThreadAttributeList(list);
                foreach (IntPtr m in memory) Marshal.FreeHGlobal(m);
                if (package != IntPtr.Zero) LocalFree(package);
                if (run != IntPtr.Zero) LocalFree(run);
            }
        }

        static void Trash(string path)
        {
            path = Path.GetFullPath(path);
            if (!File.Exists(path) && !Directory.Exists(path)) throw new IOException("there is nothing at " + path);
            SHFILEOPSTRUCT what = new SHFILEOPSTRUCT();
            what.wFunc = 3;                                                                 // FO_DELETE
            what.pFrom = path + "\0";
            what.fFlags = 0x40 | 0x10 | 0x4 | 0x400 | 0x4000;                                // to the bin, no questions, no window, but warn before a real deletion
            int code = SHFileOperation(ref what);
            if (code != 0 || what.fAnyOperationsAborted) throw new IOException("Windows could not move " + path + " to the Recycle Bin (" + code + ")");
        }

        /// <summary>A job ends with its handle. The program is also the only one allowed in it.</summary>
        static IntPtr PutInJob(IntPtr process)
        {
            IntPtr job = NewJob();
            uint all = 0xFF;                                                                // clipboard, other windows, desktop, display and shutdown
            Check(SetInformationJobObject(job, 4, ref all, 4));
            if (AssignProcessToJobObject(job, process)) return job;
            CloseHandle(job);                                                               // these limits cannot be nested in another job. The container still holds
            job = NewJob();
            if (AssignProcessToJobObject(job, process)) return job;
            int code = Marshal.GetLastWin32Error();
            CloseHandle(job);
            throw new Win32Exception(code);
        }

        static IntPtr NewJob()
        {
            IntPtr job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Win32Exception();
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            limits.BasicLimitInformation.LimitFlags = 0x2000 | 0x8;                          // stop on close, number of processes
            limits.BasicLimitInformation.ActiveProcessLimit = 1;
            Check(SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(limits)));
            return job;
        }

        static IntPtr Allocate(List<IntPtr> memory, int size)
        {
            IntPtr p = Marshal.AllocHGlobal(size);
            memory.Add(p);
            return p;
        }

        /// <summary>Quotes one argument the way Windows programs take their command line apart.</summary>
        public static string Quote(string arg)
        {
            if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return arg;
            StringBuilder s = new StringBuilder("\"");
            int slashes = 0;
            foreach (char c in arg)
            {
                if (c == '\\') { slashes++; continue; }
                s.Append('\\', c == '"' ? 2 * slashes + 1 : slashes).Append(c);
                slashes = 0;
            }
            return s.Append('\\', 2 * slashes).Append('"').ToString();
        }

        static void Check(bool ok) { if (!ok) throw new Win32Exception(); }

        const int HandleList = 0x20002, SecurityCapabilities = 0x20009, ChildProcessPolicy = 0x2000E;

        [StructLayout(LayoutKind.Sequential)]
        struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct WIN32_FIND_DATA
        {
            public uint dwFileAttributes;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftCreationTime, ftLastAccessTime, ftLastWriteTime;
            public uint nFileSizeHigh, nFileSizeLow, dwReserved0, dwReserved1;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string cFileName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string cAlternateFileName;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct SHFILEOPSTRUCT
        {
            public IntPtr hwnd;
            public uint wFunc;
            public string pFrom, pTo;
            public ushort fFlags;
            public bool fAnyOperationsAborted;
            public IntPtr hNameMappings;
            public string lpszProgressTitle;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct SECURITY_CAPABILITIES { public IntPtr AppContainerSid; public IntPtr Capabilities; public uint CapabilityCount; public uint Reserved; }

        [StructLayout(LayoutKind.Sequential)]
        struct STARTUPINFO
        {
            public int cb;
            public IntPtr lpReserved, lpDesktop, lpTitle;
            public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
            public short wShowWindow, cbReserved2;
            public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }

        [StructLayout(LayoutKind.Sequential)]
        struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass, SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }

        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
        }

        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        static extern int CreateAppContainerProfile(string name, string displayName, string description, IntPtr capabilities, uint count, out IntPtr sid);
        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, EntryPoint = "SHFileOperationW")]
        static extern int SHFileOperation(ref SHFILEOPSTRUCT operation);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "FindFirstFileW")]
        static extern IntPtr FindFirstFile(string pattern, out WIN32_FIND_DATA found);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "FindNextFileW")]
        static extern bool FindNextFile(IntPtr search, out WIN32_FIND_DATA found);
        [DllImport("kernel32.dll")]
        static extern bool FindClose(IntPtr search);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr OpenProcess(uint access, bool inherit, int id);
        [DllImport("kernel32.dll")]
        static extern IntPtr GetCurrentProcess();
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr GetStdHandle(int which);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool DuplicateHandle(IntPtr fromProcess, IntPtr handle, IntPtr toProcess, out IntPtr copy, uint access, bool inherit, uint options);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern uint WaitForMultipleObjects(uint count, IntPtr[] handles, bool all, uint ms);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool ConvertStringSidToSid(string text, out IntPtr sid);
        [DllImport("advapi32.dll")]
        static extern IntPtr FreeSid(IntPtr sid);
        [DllImport("kernel32.dll")]
        static extern IntPtr LocalFree(IntPtr memory);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returnSize);
        [DllImport("kernel32.dll")]
        static extern void DeleteProcThreadAttributeList(IntPtr list);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "CreateProcessW")]
        static extern bool CreateProcess(string program, StringBuilder line, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint flags,
            IntPtr environment, string folder, ref STARTUPINFOEX start, out PROCESS_INFORMATION process);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetInformationJobObject(IntPtr job, int kind, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetInformationJobObject(IntPtr job, int kind, ref uint info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool TerminateProcess(IntPtr process, uint code);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool GetExitCodeProcess(IntPtr process, out int code);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CloseHandle(IntPtr handle);
    }
}
