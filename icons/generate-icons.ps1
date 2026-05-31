Add-Type -AssemblyName System.Drawing

$iconDir = "c:\xiaohu\ai\project_dev\dianzishu\icons"
$gradients = @(
    @{Size=16; Name="icon16.png"},
    @{Size=48; Name="icon48.png"},
    @{Size=128; Name="icon128.png"}
)

foreach ($item in $gradients) {
    $size = $item.Size
    $bitmap = New-Object System.Drawing.Bitmap($size, $size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(102, 126, 234),
        [System.Drawing.Color]::FromArgb(118, 75, 162),
        [System.Drawing.Drawing2D.LinearGradientMode]::ForwardDiagonal
    )

    $cornerRadius = [int]($size * 0.15)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $cornerRadius, $cornerRadius, 180, 90)
    $path.AddArc($size - $cornerRadius, 0, $cornerRadius, $cornerRadius, 270, 90)
    $path.AddArc($size - $cornerRadius, $size - $cornerRadius, $cornerRadius, $cornerRadius, 0, 90)
    $path.AddArc(0, $size - $cornerRadius, $cornerRadius, $cornerRadius, 90, 90)
    $path.CloseFigure()
    $graphics.FillPath($brush, $path)

    $penWidth = [Math]::Max(1, [int]($size * 0.03))
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, $penWidth)
    $margin = [int]($size * 0.23)
    $bookWidth = $size - (2 * $margin)
    $bookHeight = [int]($size * 0.61)
    $top = [int]($size * 0.19)

    $graphics.DrawRectangle($pen, $margin, $top, $bookWidth, $bookHeight)

    $lineStartX = [int]($size * 0.31)
    $lineEndX = [int]($size * 0.91)
    $lineY = [int]($size * 0.36)
    $lineSpacing = [int]($size * 0.08)
    $lineWidth = [Math]::Max(1, [int]($size * 0.02))

    $pen.Width = $lineWidth
    for ($i = 0; $i -lt 4; $i++) {
        $currentY = $lineY + ($i * $lineSpacing)
        $lineLength = $lineEndX - $lineStartX - ([int]($i * $size * 0.02))
        if ($currentY -lt ($top + $bookHeight - $lineWidth)) {
            $graphics.DrawLine($pen, $lineStartX, $currentY, $lineStartX + $lineLength, $currentY)
        }
    }

    $outputPath = Join-Path $iconDir $item.Name
    $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $graphics.Dispose()
    $bitmap.Dispose()
    $brush.Dispose()
    $pen.Dispose()
    $path.Dispose()
}

Write-Host "Icons generated successfully!" -ForegroundColor Green
