# UI Consistency Rules (enforced)

## Card Components
- **Container**: Use `Card` with `elevation={24}`, `borderRadius: 4`, `overflow: 'hidden'`
- **Background**: `linear-gradient(145deg, ${theme.palette.background.paper} 0%, ${theme.palette.grey[50]} 100%)`
- **Border**: `1px solid ${theme.palette.divider}20`
- **Max Width**: `500px` for auth forms, `100%` for other content
- **Padding**: `p: 4` for CardContent

## Header Sections
- **Background**: `theme.palette.gradients.primary`
- **Padding**: `p: 4`
- **Text Alignment**: `textAlign: 'center'`
- **Position**: `position: 'relative'`, `overflow: 'hidden'`
- **Icon**: `fontSize: 48`, `color: 'white'`, `mb: 2`
- **Title**: `variant="h4"`, `color: 'white'`, `fontWeight: 700`, `mb: 1`
- **Subtitle**: `color: 'rgba(255,255,255,0.9)'`

## Form Sections
- **Container**: `Box` with `mb: 3`, `textAlign: 'center'`
- **Title**: `variant="h6"`, `fontWeight: 600`, `color: 'text.primary'`, `mb: 1`
- **Description**: `variant="body2"`, `color: 'text.secondary'`

## Text Fields
- **Container**: Wrap in `Box` for spacing
- **Props**: `required`, `fullWidth`, `variant="outlined"`
- **Styling**: 
  ```tsx
  sx={{
    '& .MuiOutlinedInput-root': {
      borderRadius: 2,
      '&:hover .MuiOutlinedInput-notchedOutline': {
        borderColor: 'primary.main',
      },
    }
  }}
  ```
- **Icons**: Use `InputAdornment` with `startAdornment` for field icons

## Buttons
- **Primary Button**:
  ```tsx
  sx={{ 
    py: 1.5,
    borderRadius: 2,
    background: (theme) => theme.palette.gradients.primary,
    '&:hover': {
      background: (theme) => theme.palette.gradients.primary,
      transform: 'translateY(-1px)',
      boxShadow: 4
    },
    transition: 'all 0.2s ease-in-out'
  }}
  ```
- **Secondary Button**:
  ```tsx
  sx={{
    px: 4,
    py: 1.5,
    fontSize: '1.125rem',
    borderRadius: 2,
    borderColor: 'secondary.main',
    color: 'secondary.main',
    '&:hover': {
      backgroundColor: 'secondary.light',
      borderColor: 'secondary.main',
      transform: 'translateY(-1px)',
    },
    transition: 'all 0.2s ease-in-out',
  }}
  ```

## Error/Success Messages
- **Container**: `Box` with `p: 2`, `borderRadius: 2`
- **Error**: `backgroundColor: 'error.light'`, `color: 'error.contrastText'`
- **Success**: `backgroundColor: 'success.light'`, `color: 'success.contrastText'`
- **Text**: `variant="body2"`

## Dividers
- **Container**: `Divider` with `sx={{ my: 2 }}`
- **Text**: `Typography` with `variant="body2"`, `color="text.secondary"`

## Links
- **Container**: `Box` with `textAlign: 'center'`
- **Text**: `variant="body2"`, `color="text.secondary"`
- **Link Styling**:
  ```tsx
  sx={{ 
    fontWeight: 600,
    textDecoration: 'none',
    '&:hover': {
      textDecoration: 'underline'
    }
  }}
  ```

## Page Layouts
- **Container**: `Box` with `minHeight: '100vh'`, `display: 'flex'`, `flexDirection: 'column'`
- **Content Area**: `Box` with `flexGrow: 1`, gradient background, `display: 'flex'`, `alignItems: 'center'`, `py: 4`
- **Background**: `linear-gradient(135deg, ${theme.palette.primary.main}15 0%, ${theme.palette.secondary.main}15 100%)`

## Floating Animations
- **Keyframes**:
  ```css
  @keyframes float {
    0%, 100% { transform: translateY(0px) rotate(0deg); }
    50% { transform: translateY(-20px) rotate(180deg); }
  }
  ```
- **Shapes**: Use `Box` with `position: 'absolute'`, `borderRadius: '50%'`, `background: 'rgba(255,255,255,0.1)'`, `animation: 'float 6s ease-in-out infinite'`

## Spacing
- **Stack Spacing**: `spacing={3}` for form elements
- **Button Spacing**: `spacing={2}` for button groups
- **Section Spacing**: `mb: 3` for section headers

## Icons
- **Field Icons**: Use `color="action"` for input adornments
- **Header Icons**: Use `color: 'white'` for header section icons
- **Size**: `fontSize: 48` for header icons, default for field icons

## Responsive Design
- **Container**: `maxWidth="md"` for page containers
- **Card**: `maxWidth: 500` for auth forms
- **Padding**: Use responsive padding where appropriate

## Do / Don't
- DO: Use the exact styling patterns above for consistency
- DO: Wrap form fields in `Box` containers for proper spacing
- DO: Use theme colors and gradients from `src/theme.ts`
- DON'T: Use different border radius values (stick to 2 for inputs, 4 for cards)
- DON'T: Use different button styling patterns
- DON'T: Use different card elevation or background patterns
- DON'T: Hard-code colors - always use theme tokens
