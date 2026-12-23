using System.Buffers.Binary;
using System.Numerics;
using System.Text;

namespace Blok.Server.Yjs;

/// <summary>
/// lib0's encoder, byte-for-byte: varuint (LEB128), varint (sign in bit 0x40
/// of the first byte), varstring, varuint8array and big-endian floats.
/// </summary>
internal sealed class Lib0Writer
{
  /// <summary>lib0 never writes a number above Number.MAX_SAFE_INTEGER.</summary>
  private const double MaxSafeInteger = 9007199254740991d;

  /// <summary>
  /// lib0 encodes through TextEncoder, which substitutes U+FFFD for an
  /// unpaired surrogate. Throwing instead would refuse a diff whose first
  /// struct starts on the low half of an astral character, which any peer's
  /// state vector can ask for. Reading stays strict — that is a separate
  /// encoder, in Lib0Reader.
  /// </summary>
  private static readonly UTF8Encoding SubstitutingUtf8 = new(
      encoderShouldEmitUTF8Identifier: false,
      throwOnInvalidBytes: false);

  private byte[] buffer = [];
  private int length;

  /// <summary>Makes room for <paramref name="size"/> more bytes.</summary>
  public void Reserve(int size)
  {
    if (buffer.Length - length < size)
    {
      Array.Resize(ref buffer, Math.Max(length + size, (int)Math.Min(2L * Math.Max(buffer.Length, 32), Array.MaxLength)));
    }
  }

  /// <summary>The next <paramref name="size"/> bytes, for the caller to fill.</summary>
  private Span<byte> Take(int size)
  {
    Reserve(size);
    length += size;

    return buffer.AsSpan(length - size, size);
  }

  public void WriteUint8(byte value)
  {
    if (length == buffer.Length)
    {
      Reserve(1);
    }

    buffer[length++] = value;
  }

  public void WriteVarUint(ulong value)
  {
    while (value > 0x7F)
    {
      WriteUint8((byte)(0x80 | (value & 0x7F)));
      value >>= 7;
    }

    WriteUint8((byte)value);
  }

  /// <summary>
  /// Takes a double because lib0 writes JavaScript numbers: negative zero is
  /// a distinct input and writes 0x40, which no integral type can express.
  /// </summary>
  public void WriteVarInt(double integral)
  {
    if (!double.IsInteger(integral) || Math.Abs(integral) > MaxSafeInteger)
    {
      throw new ArgumentOutOfRangeException(
          nameof(integral),
          integral,
          "lib0: a varint is an integer no larger than 2^53-1.");
    }

    // IsNegative is lib0's isNegativeZero: the sign bit, so -0 counts.
    var negative = double.IsNegative(integral);
    var magnitude = (ulong)Math.Abs(integral);

    WriteUint8((byte)(
        (magnitude > 0x3F ? 0x80 : 0) |
        (negative ? 0x40 : 0) |
        (byte)(magnitude & 0x3F)));
    magnitude >>= 6;

    while (magnitude > 0)
    {
      WriteUint8((byte)((magnitude > 0x7F ? 0x80 : 0) | (byte)(magnitude & 0x7F)));
      magnitude >>= 7;
    }
  }

  public void WriteVarString(string value)
  {
    ArgumentNullException.ThrowIfNull(value);

    var size = SubstitutingUtf8.GetByteCount(value);

    WriteVarUint((ulong)size);
    SubstitutingUtf8.GetBytes(value, Take(size));
  }

  public void WriteVarBytes(ReadOnlySpan<byte> value)
  {
    WriteVarUint((ulong)value.Length);
    value.CopyTo(Take(value.Length));
  }

  public void WriteFloat32BigEndian(float value)
  {
    BinaryPrimitives.WriteSingleBigEndian(Take(4), value);
  }

  public void WriteFloat64BigEndian(double value)
  {
    BinaryPrimitives.WriteDoubleBigEndian(Take(8), value);
  }

  public void WriteBigInt64BigEndian(BigInteger value)
  {
    BinaryPrimitives.WriteInt64BigEndian(Take(8), (long)value);
  }

  public byte[] ToArray()
  {
    return buffer.AsSpan(0, length).ToArray();
  }
}
