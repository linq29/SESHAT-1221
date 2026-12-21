import socket
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.request import urlopen

import webview

import benten
import desktop


class Desktop(unittest.TestCase):
    def test_loopback_lifecycle(self):
        def check_server(**kwargs):
            self.assertEqual(benten.host.split(":")[0], "127.0.0.1")
            self.assertEqual(window.call_args.args[1], f"http://{benten.host}/")
            with urlopen(window.call_args.args[1], timeout=3) as response:
                self.assertIn(b"/static/app.js", response.read())

        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(sys, "argv", ["desktop.py", "--library", folder]),
            patch.object(webview, "create_window") as window,
            patch.object(webview, "start", side_effect=check_server) as start,
        ):
            desktop.main()
            start.assert_called_once()
            with socket.socket() as client:
                client.settimeout(2)
                self.assertNotEqual(client.connect_ex(("127.0.0.1", int(benten.host.split(":")[1]))), 0)
