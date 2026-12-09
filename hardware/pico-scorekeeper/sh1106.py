"""Minimal zero-dependency MicroPython I2C driver for 1.3" SH1106 128x64 OLEDs."""

from micropython import const
import framebuf

_SET_CONTRAST = const(0x81)
_SET_ENTIRE_ON = const(0xA4)
_SET_NORM_INV = const(0xA6)
_SET_DISP = const(0xAE)
_SET_SCAN_DIR = const(0xC0)
_SET_SEG_REMAP = const(0xA0)
_SET_DISP_START_LINE = const(0x40)
_SET_MUX_RATIO = const(0xA8)
_SET_DISP_OFFSET = const(0xD3)
_SET_DISP_CLK_DIV = const(0xD5)
_SET_PRECHARGE = const(0xD9)
_SET_COM_PIN_CFG = const(0xDA)
_SET_VCOM_DESEL = const(0xDB)
_SET_CHARGE_PUMP = const(0xAD)


class SH1106_I2C(framebuf.FrameBuffer):
    def __init__(self, width, height, i2c, addr=0x3C, col_offset=2, rotate180=False):
        self.width = width
        self.height = height
        self.pages = self.height // 8
        self.i2c = i2c
        self.addr = addr
        self.col_offset = col_offset
        self.buffer = bytearray(self.pages * self.width)
        self._page_buf = bytearray(self.width + 1)
        self._page_buf[0] = 0x40
        super().__init__(self.buffer, self.width, self.height, framebuf.MONO_VLSB)
        self.init_display(rotate180=rotate180)

    def write_cmd(self, cmd):
        self.i2c.writeto(self.addr, bytes((0x00, cmd)))

    def init_display(self, rotate180=False):
        cmds = (
            _SET_DISP | 0x00,          # Display OFF
            _SET_DISP_CLK_DIV, 0x80,   # Clock divide ratio
            _SET_MUX_RATIO, self.height - 1,
            _SET_DISP_OFFSET, 0x00,
            _SET_DISP_START_LINE | 0x00,
            _SET_CHARGE_PUMP, 0x8B,    # Enable internal DC-DC charge pump
            _SET_SEG_REMAP | (0x00 if rotate180 else 0x01),
            _SET_SCAN_DIR | (0x00 if rotate180 else 0x08),
            _SET_COM_PIN_CFG, 0x12,
            _SET_CONTRAST, 0xCF,
            _SET_PRECHARGE, 0x1F,
            _SET_VCOM_DESEL, 0x40,
            _SET_ENTIRE_ON,
            _SET_NORM_INV,
            _SET_DISP | 0x01,          # Display ON
        )
        for cmd in cmds:
            self.write_cmd(cmd)
        self.fill(0)
        self.show()

    def contrast(self, value):
        self.write_cmd(_SET_CONTRAST)
        self.write_cmd(value & 0xFF)

    def invert(self, invert):
        self.write_cmd(_SET_NORM_INV | (1 if invert else 0))

    def show(self):
        col_low = 0x00 | (self.col_offset & 0x0F)
        col_high = 0x10 | (self.col_offset >> 4)
        mv = memoryview(self.buffer)
        for page in range(self.pages):
            self.i2c.writeto(self.addr, bytes((0x00, 0xB0 | page, col_low, col_high)))
            start = page * self.width
            self._page_buf[1:] = mv[start : start + self.width]
            self.i2c.writeto(self.addr, self._page_buf)

    def text_scaled(self, text, x, y, scale=2, color=1):
        """Draw crisp integer-scaled text using the built-in 8x8 MicroPython font."""
        if not text:
            return
        if scale <= 1:
            self.text(text, x, y, color)
            return
        w = len(text) * 8
        tmp_buf = bytearray(w)  # 8 pixels high = 1 byte per column in MONO_VLSB
        tmp_fb = framebuf.FrameBuffer(tmp_buf, w, 8, framebuf.MONO_VLSB)
        tmp_fb.fill(0)
        tmp_fb.text(text, 0, 0, 1)
        for col in range(w):
            col_byte = tmp_buf[col]
            if not col_byte:
                continue
            px = x + col * scale
            for row in range(8):
                if col_byte & (1 << row):
                    self.fill_rect(px, y + row * scale, scale, scale, color)
