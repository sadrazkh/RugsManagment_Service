namespace BaleDay.Desktop.Storage;

/// <summary>
/// کارها بیرون از نخ پنجره ولی دقیقاً به ترتیب <b>صدا زدن</b> اجرا می‌شوند؛ پس ذخیرهٔ قدیمی هیچ‌وقت بعد از ذخیرهٔ تازه
/// نمی‌نشیند. خطای یک کار فقط به صاحب همان کار می‌رسد و صف ادامه می‌دهد.
/// </summary>
internal sealed class SerialQueue
{
    private readonly Lock _gate = new();
    private Task _tail = Task.CompletedTask;
    private int _pending;

    public int Pending => Volatile.Read(ref _pending);

    public Task<T> Enqueue<T>(Func<T> work)
    {
        lock (_gate)
        {
            Interlocked.Increment(ref _pending);
            var task = _tail.ContinueWith(
                _ =>
                {
                    try
                    {
                        return work();
                    }
                    finally
                    {
                        Interlocked.Decrement(ref _pending);
                    }
                },
                CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);
            _tail = task;
            return task;
        }
    }

    /// <summary>تا پایان هر چه تا این لحظه در صف بوده.</summary>
    public Task WhenIdle()
    {
        lock (_gate)
            return _tail.ContinueWith(_ => { }, CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);
    }
}
