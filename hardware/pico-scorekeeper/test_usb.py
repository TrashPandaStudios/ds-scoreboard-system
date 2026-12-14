"""Host tests for the wired firmware and bridge. Run with python -B -m unittest test_usb."""
import binascii
import importlib.util
import io
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import bridge


def load_pico():
    """Run the actual firmware on CPython with a regular Pico's pins and OLED."""
    machine = Mock()
    machine.unique_id.return_value = bytes.fromhex("0123456789abcdef")
    machine.I2C.return_value.scan.return_value = [0x3C]

    def pin(number, *args):
        if number == "LED":
            raise ValueError("Use GP25")
        result = Mock(number=number)
        result.value.return_value = 1
        return result

    machine.Pin.side_effect = pin
    modules = {"machine": machine, "ubinascii": binascii, "sh1106": Mock(), "select": Mock()}
    spec = importlib.util.spec_from_file_location("wired", Path(__file__).with_name("main.py"))
    pico = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules), patch("builtins.print"), patch("builtins.open", side_effect=OSError):
        spec.loader.exec_module(pico)
    pico.now = 1000
    pico.time = SimpleNamespace(ticks_ms=lambda: pico.now, ticks_add=int.__add__, ticks_diff=int.__sub__)
    pico.print = Mock()
    pico.sys = SimpleNamespace(stdin=io.StringIO())
    pico.serial_poll.poll.side_effect = lambda _: pico.sys.stdin.tell() < len(pico.sys.stdin.getvalue())
    return pico


def receive(pico, line):
    pico.sys.stdin = io.StringIO(line.decode("ascii"))
    pico.tick()


def press(pico, name):
    pico.now += 200
    pico.BUTTONS[name].value.return_value = 0
    pico.tick()
    pico.BUTTONS[name].value.return_value = 1
    pico.tick()


def state(**changes):
    data = dict(deviceId="USB-ABCDEF", assigned=True, label="Ref 2", arenaId=2,
                side="BLUE", score=7, penalties=3, phase="NORMAL_PHASE", identify=False)
    data.update(changes)
    return data


class WiredTests(unittest.TestCase):
    def setUp(self):
        self.pico = load_pico()

    def update(self, **changes):
        receive(self.pico, (json.dumps(state(**changes)) + "\r\n").encode())

    def test_standalone_then_poll_and_unassigned_lockout(self):
        p = self.pico
        self.assertEqual(p.status_led.number, 25)
        self.assertEqual([pin.number for pin in p.BUTTONS.values()], [10, 11, 12, 13, 14])
        press(p, "SCORE_PLUS")
        self.assertEqual((p.status, p.score), ("TEST", 1))
        receive(p, bridge.POLL)
        self.assertEqual(json.loads(p.print.call_args.args[0]),
                         {"deviceId": "USB-ABCDEF", "firmwareVersion": p.FIRMWARE_VERSION})
        self.assertEqual((p.status, p.score), ("SYNC", 0))
        self.update(assigned=False, arenaId=None, side=None, score=0, penalties=0)
        p.print.reset_mock()
        for action in bridge.ACTIONS:
            press(p, action)
        p.print.assert_not_called()
        press(p, "CONFIG")
        request = json.loads(p.print.call_args.args[0])
        self.assertEqual((request["requestedArenaId"], request["requestedSide"]), (1, "RED"))
        self.assertIsNone(p.arena_id)

    def test_live_actions_wait_for_server_and_follow_reassignment(self):
        p = self.pico
        self.update()
        self.assertEqual((p.arena_id, p.team_side), (2, "BLUE"))
        command_ids = set()
        for action in bridge.ACTIONS:
            press(p, action)
            msg = json.loads(p.print.call_args.args[0])
            self.assertEqual(msg["action"], action)
            self.assertEqual(msg["deviceId"], p.DEVICE_ID)
            command_ids.add(msg["commandId"])
        self.assertEqual(len(command_ids), 4)
        self.assertEqual((p.score, p.penalties), (7, 3))
        self.update(arenaId=3, side="RED", score=11, penalties=1, ack=True)
        p.status_led.value.assert_called_with(1)
        self.assertEqual((p.arena_id, p.team_side, p.score, p.penalties), (3, "RED", 11, 1))
        press(p, "CONFIG")
        request = json.loads(p.print.call_args.args[0])
        self.assertEqual((request["requestedArenaId"], request["requestedSide"]), (3, "BLUE"))
        self.assertEqual(p.team_side, "RED")

    def test_identify_connection_loss_and_recovery(self):
        p = self.pico
        self.update(identify=True)
        p.oled.invert.assert_called_with(True)
        p.status_led.value.assert_called_with(True)
        p.now += 250
        p.tick()
        p.oled.invert.assert_called_with(False)
        self.update()
        self.assertFalse(p.identify)
        self.update(error="NO SRV")
        press(p, "SCORE_PLUS")
        self.assertEqual((p.status, p.score), ("NO SRV", 7))
        self.update()
        p.now += p.SYNC_TIMEOUT_MS + 1
        press(p, "PEN_MINUS")
        self.assertEqual((p.status, p.penalties), ("NO USB", 3))
        self.update(phase="NO_ARENA")
        press(p, "SCORE_MINUS")
        p.print.assert_not_called()
        self.update()
        press(p, "PEN_PLUS")
        p.print.assert_called_once()

    def test_incomplete_or_wrong_board_state_and_button_bounce(self):
        p = self.pico
        receive(p, b'bad\n{"deviceId":"USB-ABCDEF","assigned":true}\n')
        self.update(deviceId="USB-AABBCC")
        self.assertEqual(p.status, "TEST")
        self.update()
        press(p, "SCORE_PLUS")
        p.now += 30
        p.BUTTONS["SCORE_PLUS"].value.return_value = 0
        p.tick()
        p.now += 300
        p.tick()
        p.print.assert_called_once()

    def test_bridge_sync_retry_and_serial_framing(self):
        p = self.pico
        receive(p, bridge.POLL)
        sync = p.print.call_args.args[0].encode()
        self.update()
        press(p, "PEN_MINUS")
        action = p.print.call_args.args[0].encode()
        port = Mock()
        port.readline.side_effect = [b"bad\n", b"{bad}\n", sync[:5], sync[5:] + b"\r\n", action + b"\n"]
        with patch.object(bridge, "http_json", side_effect=[state(), TimeoutError, state(penalties=2)]) as http, \
                patch("builtins.print"), self.assertRaises(StopIteration):
            bridge.run_bridge(port, "http://host", 400)
        self.assertEqual(port.write.call_args_list[0].args[0], bridge.POLL)
        self.assertEqual(http.call_args_list[0].args,
                         ("POST", "http://host/api/devices/USB-ABCDEF/sync", {"firmwareVersion": p.FIRMWARE_VERSION}))
        self.assertEqual(http.call_args_list[1], http.call_args_list[2])
        self.assertEqual(http.call_args.args[1], "http://host/api/devices/USB-ABCDEF/command")
        self.assertEqual(http.call_args.args[2],
                         {"action": "PEN_MINUS", "commandId": json.loads(action)["commandId"]})
        receive(p, port.write.call_args.args[0])
        self.assertEqual(p.penalties, 2)
        p.status_led.value.assert_called_with(1)

    def test_bridge_discards_presses_buffered_during_outage_or_reassignment(self):
        p = self.pico
        receive(p, bridge.POLL)
        sync = p.print.call_args.args[0].encode() + b"\n"
        self.update()
        press(p, "SCORE_PLUS")
        action = p.print.call_args.args[0].encode() + b"\n"
        port = Mock()
        port.readline.side_effect = [sync, sync, action, sync, action]
        replies = [state(), TimeoutError, state(side="RED")]
        with patch.object(bridge, "http_json", side_effect=replies) as http, \
                patch("builtins.print"), self.assertRaises(StopIteration):
            bridge.run_bridge(port, "http://host", 400)
        self.assertEqual(http.call_count, 3)
        self.assertTrue(all(call.args[1].endswith("/sync") for call in http.call_args_list))
        receive(p, port.write.call_args_list[2].args[0])
        self.assertEqual(p.status, "NO SRV")
        receive(p, port.write.call_args_list[3].args[0])
        self.assertEqual((p.status, p.team_side), ("OK", "RED"))


if __name__ == "__main__":
    unittest.main()
