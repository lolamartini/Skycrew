"""Developers only: flies missions from mission-export.mjs in ArduPilot's simulator and compares the flight with the plan.

  python tools/mission-fly.py <ardupilot folder> <mission folder> <scratch folder> <name.waypoints> [instance 0-9]

Needs pymavlink and an ArduPilot source folder with the simulator built (./waf configure --board sitl; ./waf copter).
The copter's settings are the simulator's own; only a camera mount is added. No wind.
"""
import json, math, os, shutil, signal, subprocess, sys, time
from pymavlink import mavutil, mavwp

signal.signal(signal.SIGTERM, lambda *a: sys.exit(1))
AP, SRC, TMP, NAME = [os.path.abspath(a) for a in sys.argv[1:4]] + [sys.argv[4]]
N = int(sys.argv[5]) if len(sys.argv) > 5 else 0
plan = next(o for o in json.load(open(f'{SRC}/plans.json')) if o['name'] == NAME)
pad, P = plan['pad'], plan['plan']
work = f'{TMP}/flight{N}'
shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)
open(f'{work}/x.parm', 'w').write('AUTO_OPTIONS 3\nMNT1_TYPE 1\nMNT1_PITCH_MIN -90\nMNT1_PITCH_MAX 30\nSERVO9_FUNCTION 7\nSIM_WIND_SPD 0\n')
sim = subprocess.Popen([f'{AP}/build/sitl/bin/arducopter', '--model', 'quad', '--speedup', '10', '--home', f"{pad['lat']},{pad['lon']},100,0",
                        '--defaults', f'{AP}/Tools/autotest/default_params/copter.parm,{work}/x.parm', '-I', str(N)],
                       cwd=work, stdout=open(f'{work}/out.txt', 'w'), stderr=subprocess.STDOUT)
dist = lambda a, b: math.dist(a[1:4], b[1:4])
try:
    time.sleep(1.5)
    m = mavutil.mavlink_connection(f'tcp:127.0.0.1:{5760 + 10 * N}', source_system=255)
    m.wait_heartbeat(timeout=10)
    m.mav.request_data_stream_send(1, 1, mavutil.mavlink.MAV_DATA_STREAM_ALL, 10, 1)
    load = mavwp.MAVWPLoader()
    count = load.load(f'{SRC}/{NAME}')
    m.mav.mission_count_send(1, 1, count)
    ack, t0 = None, time.time()
    while time.time() - t0 < 30:
        q = m.recv_match(type=['MISSION_REQUEST', 'MISSION_REQUEST_INT', 'MISSION_ACK'], blocking=True, timeout=3)
        if q is None or (q.get_type() == 'MISSION_ACK' and q.type in (4, 13)):  # still starting up, or asked twice
            time.sleep(0.5)
            m.mav.mission_count_send(1, 1, count)
        elif q.get_type() == 'MISSION_ACK':
            ack = q
            break
        else:
            i = load.wp(q.seq)
            m.mav.mission_item_int_send(1, 1, i.seq, i.frame, i.command, i.current, i.autocontinue, i.param1, i.param2, i.param3, i.param4, int(i.x * 1e7), int(i.y * 1e7), i.z, 0)
    if ack is None or ack.type != 0:
        sys.exit(f'{NAME}: mission refused ({ack.type if ack else "no answer"})')
    log, step, armed, landed, last, tilt, t0 = [], [], False, False, 0, 0.0, time.time()
    while time.time() - t0 < 40 and not landed:
        if sim.poll() is not None:
            sys.exit(f'{NAME}: the simulator stopped by itself')
        if not armed and time.time() - last > 1:
            last = time.time()
            m.set_mode('AUTO')
            m.mav.command_long_send(1, 1, 400, 0, 1, 0, 0, 0, 0, 0, 0)
        q = m.recv_match(blocking=True, timeout=1)
        if q is None:
            continue
        t = q.get_type()
        if t == 'MISSION_CURRENT' and log and (not step or step[-1][0] != q.seq):
            step.append((q.seq, log[-1][0]))
        elif t == 'GIMBAL_DEVICE_ATTITUDE_STATUS':
            w, x, y, z = q.q
            tilt = math.degrees(math.asin(max(-1, min(1, 2 * (w * y - z * x)))))
        elif t == 'HEARTBEAT' and q.get_srcComponent() == 1:
            now = bool(q.base_mode & 128)
            landed, armed = armed and not now, armed or now
        elif t == 'GLOBAL_POSITION_INT' and armed:
            a = math.radians(pad['lat'])  # metres in a degree, as in web/js/path.js
            east = (q.lon / 1e7 - pad['lon']) * (111412.84 * math.cos(a) - 93.5 * math.cos(3 * a) + 0.118 * math.cos(5 * a))
            log.append((q.time_boot_ms / 1000, east, (q.lat / 1e7 - pad['lat']) * (111132.954 - 559.822 * math.cos(2 * a) + 1.175 * math.cos(4 * a)), q.relative_alt / 1000, q.hdg / 100, tilt))
    if not log:
        sys.exit(f'{NAME}: never took off')
    rows = [l.split('\t') for l in open(f'{SRC}/{NAME}').read().strip().split('\n')[1:]]
    i0 = next(i for i, r in enumerate(rows) if r[3] == '16' and float(r[4]) >= 3)
    end = max(i for i, r in enumerate(rows) if r[3] == '201' and float(r[8]) == 0)
    i1 = max(i for i in range(end) if rows[i][3] in ('16', '82'))
    after = lambda i: min([t for s, t in step if s > i], default=None)
    a, b = after(i0), after(i1)
    if a is None or b is None:
        sys.exit(f'{NAME}: did not reach every point')
    took, T = b - a - 1, P[-1][0]  # it waits a second on the last point
    part = [l for l in log if a <= l[0] <= b - 1]
    near = [min(P, key=lambda q: dist(l, q) + 0.3 * abs(q[0] - (l[0] - a) / took * T)) for l in part]
    line = [min(dist(l, q) for q in P) for l in part]
    head = [abs((l[4] - q[4] + 540) % 360 - 180) for l, q in zip(part, near)]
    cam = [abs(l[5] - q[5]) for l, q in zip(part, near)]
    past = max([math.dist(l[1:3], P[-1][1:3]) for l in log if b - 1 <= l[0] <= b] or [0])
    mean = lambda v: sum(v) / len(v)
    print(f"{NAME[:-10]:28s} {'landed' if landed else 'NOT LANDED'} {math.hypot(*log[-1][1:3]):.1f} m from H | off the line {mean(line):.2f}, worst {max(line):.2f} m | "
          f"{took:.1f} s for {T:.1f} ({took / T * 100:.0f}%) | heading off {mean(head):.0f}, worst {max(head):.0f}° | tilt off {mean(cam):.0f}, worst {max(cam):.0f}° | end within {past:.1f} m")
finally:
    sim.kill()
